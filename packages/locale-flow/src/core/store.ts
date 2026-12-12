import { applyDocumentLang } from './document'
import { pickLocale } from './pick'
import { browserPreferences } from './preferences'
import { memoryStorage, type LocaleStorage } from './storage'
import { normalizeTag } from './tags'

export interface LocaleState {
  /** Entry of `available` in use. */
  locale: string
  /** `systemValue` or the saved entry of `available`. */
  preference: string
}

export interface LocaleStoreOptions {
  available: readonly string[]
  /** Default `'en'`. */
  fallback?: string
  aliases?: Record<string, string>
  /** Saved value meaning "follow the system". Default `'system'`. */
  systemValue?: string
  /** Default `memoryStorage()`. */
  storage?: LocaleStorage<string>
  /** Default `browserPreferences`. */
  preferences?: () => readonly (string | null | undefined)[]
  /** Set `<html lang dir>`. `true` (default) uses the global document when present. */
  documentLang?: boolean | Document
  onChange?: (state: LocaleState) => void
}

export interface LocaleStore {
  /** Frozen copy of the `available` list the store was created with. */
  readonly available: readonly string[]
  /** The saved value meaning "follow the system" (`'system'` unless set). */
  readonly systemValue: string
  /** Frozen snapshot; the same object until the state changes. */
  getState(): LocaleState
  /**
   * An entry of `available` (compared normalized) or `systemValue`; otherwise throws `RangeError`
   * synchronously. The state changes at once; the promise resolves when the storage write has
   * finished. It never rejects: a failed write still resolves.
   */
  setLocale(value: string): Promise<void>
  subscribe(listener: (state: LocaleState) => void): () => void
  /**
   * Resolves once the saved value has been read. Never rejects. A storage whose
   * `get()` returns a plain value (memory, localStorage, cookie) is read during
   * creation, so `getState()` already reflects the saved choice.
   */
  ready: Promise<LocaleState>
  /** Stops watching the storage. */
  destroy(): void
}

export function createLocaleStore(options: LocaleStoreOptions): LocaleStore {
  const available: readonly string[] = Object.freeze(Array.isArray(options.available) ? [...options.available] : [])
  const systemValue = typeof options.systemValue === 'string' ? options.systemValue : 'system'
  const storage = options.storage ?? memoryStorage<string>()
  const getPreferences = options.preferences ?? (() => browserPreferences())
  const listeners = new Set<(state: LocaleState) => void>()

  const docOption = options.documentLang ?? true
  const applyDoc = (locale: string) => {
    if (docOption === false) return
    if (docOption === true) {
      const doc = (globalThis as { document?: Document }).document
      if (doc) applyDocumentLang(locale, doc)
    } else {
      applyDocumentLang(locale, docOption)
    }
  }

  /** Entry of `available` matching `value` (normalized), or undefined. */
  const findAvailable = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined
    const n = normalizeTag(value)
    if (!n) return undefined
    return available.find((a) => normalizeTag(a) === n)
  }

  const compute = (saved: string | undefined): LocaleState => {
    let preferences: readonly (string | null | undefined)[] = []
    try {
      const p = getPreferences()
      if (Array.isArray(p)) preferences = p
    } catch {
      // ignore: treat as no preferences
    }
    const locale = pickLocale({
      saved: saved ?? null,
      preferences,
      available,
      fallback: options.fallback,
      aliases: options.aliases,
      systemValue,
    })
    return Object.freeze({ locale, preference: saved ?? systemValue })
  }

  // Read the saved value now when the storage answers synchronously; only go async for thenables.
  let initialSaved: unknown
  let pendingRead: PromiseLike<unknown> | undefined
  try {
    const result = storage.get()
    if (result && typeof (result as PromiseLike<unknown>).then === 'function') pendingRead = result as PromiseLike<unknown>
    else initialSaved = result
  } catch {
    // ignore: unreadable storage means no saved choice
  }

  let state = compute(findAvailable(initialSaved))
  // With an async read the saved locale is not known yet: leave the document alone until it settles.
  if (pendingRead === undefined) applyDoc(state.locale)

  const notify = () => {
    // Same frozen object getState() returns (stable identity for useSyncExternalStore).
    const snapshot = state
    const all = options.onChange ? [options.onChange, ...listeners] : [...listeners]
    for (const listener of all) {
      // A listener changed the state again: the nested notify already delivered the newer state to everyone.
      if (state !== snapshot) return
      try {
        listener(snapshot)
      } catch (err) {
        console.error('[locale-flow] locale listener failed:', err)
      }
    }
  }

  /** Recompute from a saved value (an available entry, or anything else = no saved choice). */
  const applySaved = (value: unknown, forceDoc = false) => {
    const next = compute(findAvailable(value))
    if (next.locale === state.locale && next.preference === state.preference) {
      // The document was left alone while the read was pending: an explicit choice brings it up to date.
      if (forceDoc) applyDoc(state.locale)
      return
    }
    state = next
    applyDoc(state.locale)
    notify()
  }

  // Set once the user (or another tab) has chosen; a late initial read must not override it.
  let overridden = false
  let destroyed = false
  // True from creation with an async read until it settles.
  let reading = pendingRead !== undefined
  // Writes of the store still in flight (sync, or async until `set` settles). While any is,
  // `watch` reports are the store's own echo and are ignored: the last `setLocale` wins.
  let writing = 0

  /**
   * Write `value` and count it as in flight until `set` returns, resolves or rejects.
   * The promise resolves at that point and never rejects.
   */
  const write = (value: string): Promise<void> => {
    writing++
    let result: unknown
    try {
      result = storage.set(value)
    } catch {
      // ignore: the state still changes for this session
    }
    if (result && typeof (result as PromiseLike<void>).then === 'function') {
      const done = () => {
        writing--
      }
      return Promise.resolve(result as PromiseLike<void>).then(done, done)
    }
    writing--
    return Promise.resolve()
  }

  let unwatch: (() => void) | undefined
  try {
    unwatch = storage.watch?.((value) => {
      if (destroyed || writing > 0) return
      overridden = true
      applySaved(value)
    })
  } catch {
    unwatch = undefined
  }

  const ready: Promise<LocaleState> = (pendingRead === undefined ? Promise.resolve() : Promise.resolve(pendingRead))
    .then(
      (value) => {
        reading = false
        if (pendingRead !== undefined && !overridden && !destroyed) applySaved(value)
      },
      () => {
        // ignore: unreadable storage means no saved choice
        reading = false
      },
    )
    .then(() => {
      // The read settled (or failed): the document must match the state, whatever applySaved found.
      if (pendingRead !== undefined && !destroyed) applyDoc(state.locale)
      return state
    })

  return {
    available,
    systemValue,
    getState: () => state,
    setLocale(value) {
      let stored: string | undefined
      if (typeof value === 'string' && value === systemValue) stored = systemValue
      else stored = findAvailable(value)
      if (stored === undefined) throw new RangeError(`[locale-flow] Unknown locale: ${String(value)}`)
      overridden = true
      const written = write(stored)
      applySaved(stored, reading)
      return written
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    ready,
    destroy() {
      destroyed = true
      try {
        unwatch?.()
      } catch {
        // ignore
      }
      unwatch = undefined
    },
  }
}
