import { applyDocumentLang } from '../core/document'
import { extensionApi } from '../core/extension-api'
import { extensionPreferences } from '../core/preferences'
import { createLocaleStore, type LocaleState, type LocaleStore, type LocaleStoreOptions } from '../core/store'
import { normalizeTag } from '../core/tags'

export interface ChromeMessage {
  message: string
  description?: string
  placeholders?: Record<string, { content: string; example?: string }>
}
export type ChromeMessages = Record<string, ChromeMessage>

type Substitutions = string | number | readonly (string | number)[]

const MESSAGE_TYPE = 'locale-flow:messages'
const REPLY_TYPE = 'locale-flow:messages:reply'
const BATCH_TYPE = 'locale-flow:messages-batch'
const BATCH_REPLY_TYPE = 'locale-flow:messages-batch:reply'
const DEFAULT_RELAY_TIMEOUT = 4000
/** `localStorage` key holding the last resolved locale of an extension page. */
const LAST_LOCALE_KEY = 'locale-flow:last-locale'
/** `$NAME$` with at least one non-digit, so `$1$UNIT$` is `$1` followed by `$UNIT$`. */
const NAMED_PLACEHOLDER = /\$([A-Za-z0-9_@]*[A-Za-z_@][A-Za-z0-9_@]*)\$/g
const LOCALE_FOLDER = /^[A-Za-z]{2,3}(_[A-Za-z0-9]{2,8})*$/

function toArray(substitutions: Substitutions | undefined): string[] {
  if (substitutions === undefined || substitutions === null) return []
  if (Array.isArray(substitutions)) return substitutions.map((s) => String(s))
  return [String(substitutions)]
}

/** Folder name for a locale (`pt-BR` → `pt_BR`), or null if it is not a valid `_locales` folder. */
function folderName(locale: unknown): string | null {
  if (typeof locale !== 'string') return null
  const folder = locale.trim().replace(/-/g, '_')
  return LOCALE_FOLDER.test(folder) ? folder : null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * After placeholders, Chrome's `$` pass: a run of `$` loses one `$`, `$1`…`$9` is a substitution,
 * and a `$` before anything else (or at the end) is dropped with that character. A `$NAME$` still
 * there (unknown placeholder) is matched first so it stays as written.
 */
const DOLLAR_SEQUENCE = new RegExp(`${NAMED_PLACEHOLDER.source}|\\$(?:(\\$+)|([1-9])|[\\s\\S]?)`, 'gu')

/**
 * chrome.i18n formatting: `$NAME$` → placeholder content (name case-insensitive, unknown left as written),
 * then in one pass over the result `$$…` → one `$` fewer, `$1`…`$9` → substitutions (missing → `''`,
 * extra ones ignored) and any other `$x` → `''`. Checked against Chrome 159's `chrome.i18n.getMessage`;
 * the one difference is a `$` before a non-ASCII character, which Chrome drops with one UTF-8 byte.
 */
export function formatMessage(entry: ChromeMessage, substitutions?: Substitutions): string {
  const message = typeof entry?.message === 'string' ? entry.message : ''
  const subs = toArray(substitutions)
  const placeholders = new Map<string, string>()
  if (isObject(entry?.placeholders)) {
    for (const [name, value] of Object.entries(entry.placeholders)) {
      if (isObject(value) && typeof value.content === 'string') placeholders.set(name.toLowerCase(), value.content)
    }
  }
  const named = message.replace(NAMED_PLACEHOLDER, (match, name: string) => {
    const content = placeholders.get(name.toLowerCase())
    return content === undefined ? match : content
  })
  return named.replace(DOLLAR_SEQUENCE, (match, name: string | undefined, run: string | undefined, n: string | undefined) => {
    if (name !== undefined) return match
    if (run !== undefined) return run
    if (n !== undefined) return subs[Number(n) - 1] ?? ''
    return ''
  })
}

/** Why a message load failed: which locale, in which context, and the error (an `Error` or whatever was thrown). */
export interface LocaleLoadError {
  locale: string
  context: 'page' | 'content'
  error: unknown
}

export interface LoadMessagesOptions {
  /** Extension API object (e.g. WXT's `browser`). Default: the `browser`/`chrome` global. */
  api?: unknown
  /** `content` only: give up on the relay after this many ms and return null. Default 4000. */
  timeout?: number
  /** Called once per failed load (it still resolves to null). Errors thrown by the hook are ignored. */
  onError?: (info: LocaleLoadError) => void
}

/** A `fetch` answer that was not ok; its text is `HTTP <status>`. */
class HttpStatusError extends Error {}

/** Error text sent in the relay reply: `HTTP <status>` for a failed fetch, `String(err)` otherwise. */
function errorText(err: unknown): string {
  return err instanceof HttpStatusError ? err.message : String(err)
}

/** The relay did not answer in time; its text is `relay timeout`. */
class RelayTimeoutError extends Error {
  constructor() {
    super('relay timeout')
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new RelayTimeoutError()), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

type LoadResult = { messages: ChromeMessages | null; error?: unknown }

function timeoutOf(options: Pick<LoadMessagesOptions, 'timeout'>): number {
  return typeof options.timeout === 'number' && options.timeout >= 0 ? options.timeout : DEFAULT_RELAY_TIMEOUT
}

/** Load without reporting: the messages, or null plus the reason (null for an invalid locale). */
async function loadMessagesResult(
  locale: string,
  context: 'page' | 'content',
  options: Pick<LoadMessagesOptions, 'api' | 'timeout'>,
): Promise<LoadResult> {
  const folder = folderName(locale)
  if (!folder) return { messages: null }
  try {
    const api = extensionApi(options.api)
    let data: unknown
    if (context === 'content') {
      const timeout = timeoutOf(options)
      const reply = await withTimeout(Promise.resolve(api.runtime.sendMessage({ type: MESSAGE_TYPE, locale: folder })), timeout)
      if (isObject(reply) && reply.type === REPLY_TYPE) {
        if (typeof reply.error === 'string' && reply.error) return { messages: null, error: new Error(reply.error) }
        data = reply.messages
      } else {
        data = null
      }
    } else {
      const res = await fetch(api.runtime.getURL(`_locales/${folder}/messages.json`))
      if (!res.ok) return { messages: null, error: new HttpStatusError(`HTTP ${res.status}`) }
      data = await res.json()
    }
    return { messages: isObject(data) ? (data as ChromeMessages) : null }
  } catch (error) {
    return { messages: null, error }
  }
}

function reportError(options: LoadMessagesOptions, info: LocaleLoadError): void {
  if (typeof options.onError !== 'function') return
  try {
    options.onError(info)
  } catch {
    // ignore: a failing hook must not break the load
  }
}

/**
 * `content`: one batch request to the relay for all folders. If the background does not know the
 * batch type (other reply or rejected `sendMessage`), one 0.1.0 request per folder with the time left.
 */
async function relayBatch(folders: string[], options: Pick<LoadMessagesOptions, 'api' | 'timeout'>): Promise<Map<string, LoadResult>> {
  const timeout = timeoutOf(options)
  const started = Date.now()
  const results = new Map<string, LoadResult>()
  try {
    const api = extensionApi(options.api)
    const reply = await withTimeout(Promise.resolve(api.runtime.sendMessage({ type: BATCH_TYPE, locales: folders })), timeout)
    if (isObject(reply) && reply.type === BATCH_REPLY_TYPE && isObject(reply.messages)) {
      const messages = reply.messages
      const errors = isObject(reply.errors) ? reply.errors : {}
      for (const folder of folders) {
        const text = errors[folder]
        if (typeof text === 'string' && text) results.set(folder, { messages: null, error: new Error(text) })
        else results.set(folder, { messages: isObject(messages[folder]) ? (messages[folder] as ChromeMessages) : null })
      }
      return results
    }
  } catch (error) {
    if (error instanceof RelayTimeoutError) {
      for (const folder of folders) results.set(folder, { messages: null, error })
      return results
    }
  }
  const left = Math.max(0, timeout - (Date.now() - started))
  const loaded = await Promise.all(folders.map((folder) => loadMessagesResult(folder, 'content', { api: options.api, timeout: left })))
  folders.forEach((folder, i) => results.set(folder, loaded[i]))
  return results
}

/**
 * `messages.json` of a locale folder. `page` fetches it from the extension; `content` asks the
 * background (see `registerLocaleRelay`) and accepts only the relay's reply. Null on any failure
 * or when the relay does not answer in time; `onError` says why.
 */
export async function loadMessages(
  locale: string,
  context: 'page' | 'content',
  options: LoadMessagesOptions = {},
): Promise<ChromeMessages | null> {
  const { messages, error } = await loadMessagesResult(locale, context, options)
  if (error !== undefined) reportError(options, { locale, context, error })
  return messages
}

/**
 * Several locales at once, keyed by the locales passed in (null when one fails). `page` loads each
 * file in parallel; `content` asks the relay once (`locale-flow:messages-batch`) and, if the background
 * only knows 0.1.0, asks once per locale within the same total `timeout`. `onError` fires once per failed locale.
 */
export async function loadMessagesBatch(
  locales: readonly string[],
  context: 'page' | 'content',
  options: LoadMessagesOptions = {},
): Promise<Record<string, ChromeMessages | null>> {
  const unique = [...new Set(Array.isArray(locales) ? locales : [])]
  const folders = [...new Set(unique.map(folderName).filter((folder): folder is string => folder !== null))]
  let byFolder: Map<string, LoadResult>
  if (context === 'content' && folders.length > 0) {
    byFolder = await relayBatch(folders, options)
  } else {
    const loaded = await Promise.all(folders.map((folder) => loadMessagesResult(folder, 'page', options)))
    byFolder = new Map(folders.map((folder, i) => [folder, loaded[i]]))
  }
  const result: Record<string, ChromeMessages | null> = {}
  for (const locale of unique) {
    const folder = folderName(locale)
    const loaded = folder ? byFolder.get(folder) : undefined
    result[locale] = loaded?.messages ?? null
    if (loaded?.error !== undefined) reportError(options, { locale, context, error: loaded.error })
  }
  return result
}

/**
 * In the background: answer content scripts' `locale-flow:messages` requests with
 * `{ type: 'locale-flow:messages:reply', messages, error? }` (`error` is the failure text), and
 * `locale-flow:messages-batch` requests with `{ type: 'locale-flow:messages-batch:reply', messages, errors? }`
 * (both keyed by folder). Loaded files are kept in memory per registration; failures are not. Returns the unregister function.
 */
export function registerLocaleRelay(options: { api?: unknown } = {}): () => void {
  let onMessage: any
  try {
    onMessage = extensionApi(options?.api)?.runtime?.onMessage
  } catch {
    onMessage = undefined
  }
  if (!onMessage?.addListener) return () => {}
  const cache = new Map<string, Promise<LoadResult>>()
  const load = (folder: string): Promise<LoadResult> => {
    let promise = cache.get(folder)
    if (!promise) {
      const loading = loadMessagesResult(folder, 'page', { api: options?.api })
      cache.set(folder, loading)
      // Do not keep failures: the next request tries again.
      loading.then((loaded) => {
        if (!loaded.messages && cache.get(folder) === loading) cache.delete(folder)
      })
      promise = loading
    }
    return promise
  }
  const answerOne = (locale: unknown) => {
    const folder = folderName(locale)
    return (folder ? load(folder) : Promise.resolve<LoadResult>({ messages: null })).then((loaded) => ({
      type: REPLY_TYPE,
      messages: loaded.messages,
      ...(loaded.error !== undefined ? { error: errorText(loaded.error) } : {}),
    }))
  }
  const answerBatch = (locales: unknown[]) => {
    const folders = [...new Set(locales.map(folderName).filter((folder): folder is string => folder !== null))]
    return Promise.all(folders.map(load)).then((loaded) => {
      const messages: Record<string, ChromeMessages | null> = {}
      const errors: Record<string, string> = {}
      folders.forEach((folder, i) => {
        messages[folder] = loaded[i].messages
        if (loaded[i].error !== undefined) errors[folder] = errorText(loaded[i].error)
      })
      return { type: BATCH_REPLY_TYPE, messages, ...(Object.keys(errors).length > 0 ? { errors } : {}) }
    })
  }
  const listener = (message: unknown, _sender: unknown, sendResponse?: (response: unknown) => void) => {
    if (!isObject(message)) return undefined
    let result: Promise<unknown>
    if (message.type === MESSAGE_TYPE) result = answerOne(message.locale)
    else if (message.type === BATCH_TYPE && Array.isArray(message.locales)) result = answerBatch(message.locales)
    else return undefined
    if (typeof sendResponse === 'function') {
      result.then((data) => {
        try {
          sendResponse(data)
        } catch {
          // ignore: the requester went away
        }
      })
      return true
    }
    return result
  }
  try {
    onMessage.addListener(listener)
  } catch {
    return () => {}
  }
  return () => {
    try {
      onMessage.removeListener(listener)
    } catch {
      // ignore
    }
  }
}

export interface ExtensionLocaleOptions extends Omit<LocaleStoreOptions, 'preferences' | 'documentLang'> {
  /** Extension API object (e.g. WXT's `browser`). Default: the `browser`/`chrome` global. */
  api?: unknown
  /** Called when a locale's messages fail to load (the locale then falls back). Never throws into the app. */
  onError?: (info: LocaleLoadError) => void
  /** Manifest `default_locale`. Default `'en'`. */
  defaultLocale?: string
  /** Default `'page'`. `'content'` never touches the document and loads messages through the background relay. */
  context?: 'page' | 'content'
  /** `content` only: ms to wait for the background relay before using `i18n.getMessage`. Default 4000. */
  relayTimeout?: number
  /**
   * `page` only: remember the last resolved locale in `localStorage` and use it as the first guess for
   * `<html lang dir>` while the (async) extension storage is read; the real storage always wins. Default `true`.
   */
  rememberLocale?: boolean
}

export interface ExtensionLocale {
  store: LocaleStore
  t(key: string, substitutions?: Substitutions): string
  /** Store ready and messages loaded. Never rejects. */
  ready: Promise<void>
  /**
   * `store.setLocale(value)`, then waits: resolves once the storage write has finished and the
   * messages of the new locale have loaded or failed (`onError` is called as usual). Never rejects;
   * a call overtaken by a newer one still resolves. An unknown value throws `RangeError` synchronously.
   */
  setLocale(value: string): Promise<void>
  /** Fires after the messages for a new locale are loaded. */
  subscribe(listener: () => void): () => void
}

type Catalog = Map<string, ChromeMessage>

function toCatalog(messages: ChromeMessages | null): Catalog | null {
  if (!messages) return null
  const catalog: Catalog = new Map()
  for (const [key, entry] of Object.entries(messages)) {
    if (isObject(entry) && typeof entry.message === 'string') catalog.set(key.toLowerCase(), entry as unknown as ChromeMessage)
  }
  return catalog
}

/** The saved last locale, or null when there is none or `localStorage` is unreadable. */
function readLastLocale(): string | null {
  try {
    return localStorage.getItem(LAST_LOCALE_KEY)
  } catch {
    return null
  }
}

function writeLastLocale(locale: string): void {
  try {
    localStorage.setItem(LAST_LOCALE_KEY, locale)
  } catch {
    // ignore: nothing to remember it with
  }
}

export function createExtensionLocale(options: ExtensionLocaleOptions): ExtensionLocale {
  const { api, onError, defaultLocale: defaultOption, context: contextOption, relayTimeout, rememberLocale, ...storeOptions } = options
  const context = contextOption === 'content' ? 'content' : 'page'
  const defaultLocale = typeof defaultOption === 'string' && defaultOption ? defaultOption : 'en'
  const systemValue = typeof options.systemValue === 'string' ? options.systemValue : 'system'

  const store = createLocaleStore({
    ...storeOptions,
    preferences: () => extensionPreferences(api),
    documentLang: context === 'page',
  })

  const remember = context === 'page' && rememberLocale !== false && typeof document !== 'undefined'
  if (remember) {
    // First guess for <html lang dir>: the entry of `available` equal (normalized) to the remembered one.
    const guess = normalizeTag(readLastLocale() ?? '')
    const entry = guess ? store.available.find((a) => normalizeTag(a) === guess) : undefined
    if (entry !== undefined) applyDocumentLang(entry)
  }
  /** The store's real locale becomes the document's and the remembered one. */
  const settle = (state: LocaleState) => {
    applyDocumentLang(state.locale)
    writeLastLocale(state.locale)
  }

  const listeners = new Set<() => void>()
  const cache = new Map<string, Promise<Catalog | null>>()
  let active: { system: boolean; chosen: Catalog | null; fallback: Catalog | null } = {
    system: true,
    chosen: null,
    fallback: null,
  }
  let token = 0
  let synced: LocaleState | undefined
  let current: Promise<void> = Promise.resolve()
  let settled = false

  /** Catalogs for these locales; the ones not cached yet are loaded with a single `loadMessagesBatch`. */
  const load = (locales: string[]): Promise<(Catalog | null)[]> => {
    const missing = locales.filter((locale, i) => !cache.has(locale) && locales.indexOf(locale) === i)
    if (missing.length > 0) {
      const batch = loadMessagesBatch(missing, context, { timeout: relayTimeout, api, onError })
      for (const locale of missing) {
        const promise = batch.then((loaded) => toCatalog(loaded[locale] ?? null), () => null)
        cache.set(locale, promise)
        // Do not keep failures: the file or the relay may be there next time.
        promise.then((catalog) => {
          if (!catalog && cache.get(locale) === promise) cache.delete(locale)
        })
      }
    }
    return Promise.all(locales.map((locale) => cache.get(locale) as Promise<Catalog | null>))
  }

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (err) {
        console.error('[locale-flow] locale listener failed:', err)
      }
    }
  }

  const sync = (state: LocaleState): Promise<void> => {
    synced = state
    const mine = ++token
    if (state.preference === systemValue) {
      active = { system: true, chosen: null, fallback: null }
      notify()
      return Promise.resolve()
    }
    const locale = state.locale
    return load(locale === defaultLocale ? [locale] : [locale, defaultLocale]).then(
      ([chosen, fallback]) => {
        if (mine !== token) return
        active = { system: false, chosen, fallback: locale === defaultLocale ? chosen : fallback }
        notify()
      },
      () => {},
    )
  }

  store.subscribe((state) => {
    if (remember) writeLastLocale(state.locale)
    current = sync(state)
  })

  const ready: Promise<void> = store.ready
    .then(() => {
      settled = true
      const state = store.getState()
      if (remember) settle(state)
      if (state !== synced) current = sync(state)
      return current
    })
    .then(
      () => undefined,
      () => undefined,
    )

  const getMessage = (key: string, substitutions?: Substitutions): string => {
    try {
      const text = extensionApi(api)?.i18n?.getMessage?.(key, toArray(substitutions))
      return typeof text === 'string' && text !== '' ? text : key
    } catch {
      return key
    }
  }

  return {
    store,
    t(key, substitutions) {
      if (typeof key !== 'string') return String(key)
      if (!active.system) {
        const name = key.toLowerCase()
        const entry = active.chosen?.get(name) ?? active.fallback?.get(name)
        if (entry) return formatMessage(entry, substitutions)
      }
      return getMessage(key, substitutions)
    },
    ready,
    setLocale(value) {
      const written = store.setLocale(value)
      // An unchanged state notifies nobody; before `ready` the current state may not be synced yet.
      const state = store.getState()
      // Before the first read settles the remembered guess may still be on <html>: bring it up to date now.
      if (remember && !settled) settle(state)
      if (state !== synced) current = sync(state)
      return Promise.all([written, current]).then(
        () => undefined,
        () => undefined,
      )
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
