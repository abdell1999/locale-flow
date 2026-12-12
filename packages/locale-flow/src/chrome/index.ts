import { extensionApi } from '../core/extension-api'
import { extensionPreferences } from '../core/preferences'
import { createLocaleStore, type LocaleState, type LocaleStore, type LocaleStoreOptions } from '../core/store'

export interface ChromeMessage {
  message: string
  description?: string
  placeholders?: Record<string, { content: string; example?: string }>
}
export type ChromeMessages = Record<string, ChromeMessage>

type Substitutions = string | number | readonly (string | number)[]

const MESSAGE_TYPE = 'locale-flow:messages'
const REPLY_TYPE = 'locale-flow:messages:reply'
const DEFAULT_RELAY_TIMEOUT = 4000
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
 * chrome.i18n formatting: `$NAME$` → placeholder content (name case-insensitive, unknown left as written),
 * then in one pass `$$` → `$` and `$1`…`$9` → substitutions (missing → `''`).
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
  return named.replace(/\$\$|\$([1-9])/g, (match, n: string | undefined) => {
    if (match === '$$') return '$'
    return subs[Number(n) - 1] ?? ''
  })
}

export interface LoadMessagesOptions {
  /** Extension API object (e.g. WXT's `browser`). Default: the `browser`/`chrome` global. */
  api?: unknown
  /** `content` only: give up on the relay after this many ms and return null. Default 4000. */
  timeout?: number
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      },
    )
  })
}

/**
 * `messages.json` of a locale folder. `page` fetches it from the extension; `content` asks the
 * background (see `registerLocaleRelay`) and accepts only the relay's reply. Null on any failure
 * or when the relay does not answer in time.
 */
export async function loadMessages(
  locale: string,
  context: 'page' | 'content',
  options: LoadMessagesOptions = {},
): Promise<ChromeMessages | null> {
  const folder = folderName(locale)
  if (!folder) return null
  try {
    const api = extensionApi(options.api)
    let data: unknown
    if (context === 'content') {
      const timeout = typeof options.timeout === 'number' && options.timeout >= 0 ? options.timeout : DEFAULT_RELAY_TIMEOUT
      const reply = await withTimeout(Promise.resolve(api.runtime.sendMessage({ type: MESSAGE_TYPE, locale: folder })), timeout)
      data = isObject(reply) && reply.type === REPLY_TYPE ? reply.messages : null
    } else {
      const res = await fetch(api.runtime.getURL(`_locales/${folder}/messages.json`))
      if (!res.ok) return null
      data = await res.json()
    }
    return isObject(data) ? (data as ChromeMessages) : null
  } catch {
    return null
  }
}

/**
 * In the background: answer content scripts' `locale-flow:messages` requests with
 * `{ type: 'locale-flow:messages:reply', messages }`. Returns the unregister function.
 */
export function registerLocaleRelay(options: { api?: unknown } = {}): () => void {
  let onMessage: any
  try {
    onMessage = extensionApi(options?.api)?.runtime?.onMessage
  } catch {
    onMessage = undefined
  }
  if (!onMessage?.addListener) return () => {}
  const listener = (message: unknown, _sender: unknown, sendResponse?: (response: unknown) => void) => {
    if (!isObject(message) || message.type !== MESSAGE_TYPE) return undefined
    const folder = folderName(message.locale)
    const result = (folder ? loadMessages(folder, 'page', { api: options?.api }) : Promise.resolve(null)).then((messages) => ({
      type: REPLY_TYPE,
      messages,
    }))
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
  /** Manifest `default_locale`. Default `'en'`. */
  defaultLocale?: string
  /** Default `'page'`. `'content'` never touches the document and loads messages through the background relay. */
  context?: 'page' | 'content'
  /** `content` only: ms to wait for the background relay before using `i18n.getMessage`. Default 4000. */
  relayTimeout?: number
}

export interface ExtensionLocale {
  store: LocaleStore
  t(key: string, substitutions?: Substitutions): string
  /** Store ready and messages loaded. Never rejects. */
  ready: Promise<void>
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

export function createExtensionLocale(options: ExtensionLocaleOptions): ExtensionLocale {
  const { api, defaultLocale: defaultOption, context: contextOption, relayTimeout, ...storeOptions } = options
  const context = contextOption === 'content' ? 'content' : 'page'
  const defaultLocale = typeof defaultOption === 'string' && defaultOption ? defaultOption : 'en'
  const systemValue = typeof options.systemValue === 'string' ? options.systemValue : 'system'

  const store = createLocaleStore({
    ...storeOptions,
    preferences: () => extensionPreferences(api),
    documentLang: context === 'page',
  })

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

  const load = (locale: string): Promise<Catalog | null> => {
    let promise = cache.get(locale)
    if (!promise) {
      promise = loadMessages(locale, context, { timeout: relayTimeout, api }).then(toCatalog, () => null)
      cache.set(locale, promise)
      // Do not keep failures: the file or the relay may be there next time.
      promise.then((catalog) => {
        if (!catalog && cache.get(locale) === promise) cache.delete(locale)
      })
    }
    return promise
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
    return Promise.all([load(locale), locale === defaultLocale ? null : load(defaultLocale)]).then(
      ([chosen, fallback]) => {
        if (mine !== token) return
        active = { system: false, chosen, fallback: locale === defaultLocale ? chosen : fallback }
        notify()
      },
      () => {},
    )
  }

  store.subscribe((state) => {
    current = sync(state)
  })

  const ready: Promise<void> = store.ready
    .then(() => {
      const state = store.getState()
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
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
