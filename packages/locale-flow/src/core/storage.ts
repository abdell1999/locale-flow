import { extensionApi } from './extension-api'

export interface LocaleStorage<T = string> {
  get(): T | null | undefined | Promise<T | null | undefined>
  set(value: T): void | Promise<void>
  watch?(listener: (value: T | null | undefined) => void): () => void
}

/** In-memory storage. Notifies watchers on every set. */
export function memoryStorage<T = string>(initial?: T): LocaleStorage<T> {
  let value: T | null = initial === undefined ? null : initial
  const listeners = new Set<(value: T | null | undefined) => void>()
  return {
    get: () => value,
    set(v) {
      value = v
      listeners.forEach((l) => l(v))
    },
    watch(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/**
 * localStorage under `key`. Watches the `storage` event (other tabs).
 *
 * With `options.clearValue`, `set(clearValue)` removes the key instead of writing it, as in `extensionStorage`.
 */
export function localStorageStorage(key: string, options?: { clearValue?: string }): LocaleStorage<string> {
  return {
    get() {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    set(value) {
      try {
        if (value === options?.clearValue) localStorage.removeItem(key)
        else localStorage.setItem(key, value)
      } catch {
        // ignore: private mode, quota, disabled storage
      }
    },
    watch(listener) {
      if (typeof window === 'undefined') return () => {}
      const handler = (e: StorageEvent) => {
        if (e.key === key) listener(e.newValue)
      }
      window.addEventListener('storage', handler)
      return () => window.removeEventListener('storage', handler)
    },
  }
}

/**
 * A cookie the server can read too. One year, `Path=/` and `SameSite=Lax` by default.
 *
 * With `clearValue`, `set(clearValue)` deletes the cookie instead of writing it, so with `systemValue`
 * as `clearValue` the server only ever receives a real locale.
 */
export function cookieStorage(
  name: string,
  opts: { maxAge?: number; path?: string; sameSite?: 'lax' | 'strict' | 'none'; clearValue?: string } = {},
): LocaleStorage<string> {
  const maxAge = opts.maxAge ?? 31536000
  const path = opts.path ?? '/'
  const sameSite = opts.sameSite ?? 'lax'
  return {
    get() {
      try {
        for (const part of document.cookie.split(';')) {
          const eq = part.indexOf('=')
          if (eq < 0) continue
          if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim())
        }
        return null
      } catch {
        return null
      }
    },
    set(value) {
      try {
        const ss = sameSite.charAt(0).toUpperCase() + sameSite.slice(1)
        const clear = value === opts.clearValue
        document.cookie =
          `${name}=${clear ? '' : encodeURIComponent(value)}; Max-Age=${clear ? 0 : maxAge}; Path=${path}; SameSite=${ss}` +
          (sameSite === 'none' ? '; Secure' : '')
      } catch {
        // ignore: cookies disabled
      }
    },
  }
}

/**
 * Extension storage (`local` or `sync`). `api` (e.g. WXT's `browser`) replaces the `browser`/`chrome` globals.
 *
 * With `options.clearValue`, `set(clearValue)` removes the key instead of writing it, so an app that
 * stores "automatic" as an absent key can use `systemValue` as `clearValue`. A failing remove is ignored.
 */
export function extensionStorage<T = string>(
  key: string,
  area: 'local' | 'sync' = 'local',
  api?: unknown,
  options?: { clearValue?: T },
): LocaleStorage<T> {
  return {
    async get() {
      try {
        const res = await extensionApi(api).storage[area].get(key)
        const v = res?.[key]
        return v === undefined ? null : (v as T)
      } catch {
        return null
      }
    },
    async set(value) {
      try {
        const areaApi = extensionApi(api).storage[area]
        if (options && 'clearValue' in options && value === options.clearValue) await areaApi.remove(key)
        else await areaApi.set({ [key]: value })
      } catch {
        // ignore
      }
    },
    watch(listener) {
      let onChanged: any
      try {
        onChanged = extensionApi(api)?.storage?.onChanged
      } catch {
        return () => {}
      }
      if (!onChanged?.addListener) return () => {}
      const handler = (changes: Record<string, { newValue?: T }>, areaName: string) => {
        if (areaName === area && changes && key in changes) listener(changes[key].newValue)
      }
      onChanged.addListener(handler)
      return () => {
        try {
          onChanged.removeListener(handler)
        } catch {
          // ignore
        }
      }
    },
  }
}

/**
 * One string field of an object storage. Other fields are kept on write.
 *
 * Without `options.defaults`, the first save over a settings object that does not exist yet
 * creates an object with only that field. With `defaults`, a copy of them is written along with
 * the field, but only in that case: an existing object is never filled in with defaults, and
 * `get()` and `watch` are unaffected.
 */
export function fieldStorage(
  storage: LocaleStorage<Record<string, unknown>>,
  field: string,
  options?: { defaults?: Record<string, unknown> },
): LocaleStorage<string> {
  const pick = (obj: unknown): string | null => {
    const v = obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[field] : null
    return typeof v === 'string' ? v : null
  }
  const result: LocaleStorage<string> = {
    async get() {
      try {
        return pick(await storage.get())
      } catch {
        return null
      }
    },
    async set(value) {
      try {
        const current = await storage.get()
        const obj = current && typeof current === 'object' ? current : { ...options?.defaults }
        await storage.set({ ...obj, [field]: value })
      } catch {
        // ignore
      }
    },
  }
  if (storage.watch) {
    result.watch = (listener) => {
      let prev: string | null = null
      let seeded = false
      Promise.resolve()
        .then(() => storage.get())
        .then((obj) => {
          if (!seeded) prev = pick(obj)
        })
        .catch(() => {})
      const off = storage.watch!((obj) => {
        seeded = true
        const next = pick(obj)
        if (next === prev) return
        prev = next
        listener(next)
      })
      return off
    }
  }
  return result
}
