import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Window } from 'happy-dom'
import {
  cookieStorage, extensionStorage, fieldStorage, localStorageStorage, memoryStorage,
} from '../../src/core/storage'
import { createLocaleStore } from '../../src/core/store'

const g = globalThis as any

function stubExtension() {
  const data: Record<string, Record<string, unknown>> = { local: {}, sync: {} }
  const listeners = new Set<(c: any, area: string) => void>()
  g.browser = {
    storage: {
      local: makeArea('local'),
      sync: makeArea('sync'),
      onChanged: {
        addListener: (l: any) => listeners.add(l),
        removeListener: (l: any) => listeners.delete(l),
      },
    },
  }
  function makeArea(name: string) {
    return {
      get: async (key: string) => (key in data[name] ? { [key]: data[name][key] } : {}),
      set: async (obj: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(obj)) {
          const oldValue = data[name][k]
          data[name][k] = v
          listeners.forEach((l) => l({ [k]: { oldValue, newValue: v } }, name))
        }
      },
    }
  }
  return { data, listeners }
}

// Node 26 defines a global `localStorage` getter that shadows happy-dom's; install a real one.
// A new one for each test: spies on it are not undone by `restoreAllMocks`.
let realStorage: Storage

beforeEach(() => {
  realStorage = new Window().localStorage as unknown as Storage
  vi.stubGlobal('localStorage', realStorage)
  localStorage.clear()
  document.cookie.split(';').forEach((c) => {
    const n = c.split('=')[0].trim()
    if (n) document.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  })
})
afterEach(() => {
  delete g.browser
  delete g.chrome
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function withCookieJar(accessor: { get: () => string; set: (v: string) => void }, run: () => void) {
  Object.defineProperty(document, 'cookie', { ...accessor, configurable: true })
  try {
    run()
  } finally {
    delete (document as any).cookie
  }
}

describe('memoryStorage', () => {
  it('round-trips and notifies', () => {
    const s = memoryStorage('en')
    expect(s.get()).toBe('en')
    const seen: unknown[] = []
    const off = s.watch!((v) => seen.push(v))
    s.set('es')
    expect(s.get()).toBe('es')
    off()
    s.set('fr')
    expect(seen).toEqual(['es'])
  })
  it('defaults to null', () => {
    expect(memoryStorage().get()).toBeNull()
  })
})

describe('localStorageStorage', () => {
  it('round-trips', () => {
    const s = localStorageStorage('lang')
    expect(s.get()).toBeNull()
    s.set('es')
    expect(s.get()).toBe('es')
    expect(localStorage.getItem('lang')).toBe('es')
  })
  it('swallows errors', () => {
    vi.spyOn(realStorage, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    vi.spyOn(realStorage, 'setItem').mockImplementation(() => { throw new Error('SecurityError') })
    const s = localStorageStorage('lang')
    expect(s.get()).toBeNull()
    expect(() => s.set('es')).not.toThrow()
  })
  it('watches storage events by key', () => {
    const s = localStorageStorage('lang')
    const seen: unknown[] = []
    const off = s.watch!((v) => seen.push(v))
    window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: 'x' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'lang', newValue: 'fr' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'lang', newValue: null }))
    off()
    window.dispatchEvent(new StorageEvent('storage', { key: 'lang', newValue: 'de' }))
    expect(seen).toEqual(['fr', null])
  })
  it('clearValue removes the key; other values are written', () => {
    const s = localStorageStorage('lang', { clearValue: 'system' })
    s.set('es')
    expect(localStorage.getItem('lang')).toBe('es')
    s.set('system')
    expect(localStorage.getItem('lang')).toBeNull()
    expect(s.get()).toBeNull()
  })
  it('clearValue swallows a failing remove', () => {
    vi.spyOn(realStorage, 'removeItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(() => localStorageStorage('lang', { clearValue: 'system' }).set('system')).not.toThrow()
  })
})

describe('cookieStorage', () => {
  it('round-trips with encoding', () => {
    const s = cookieStorage('lang')
    expect(s.get()).toBeNull()
    s.set('zh-Hant;x y')
    expect(s.get()).toBe('zh-Hant;x y')
  })
  it('does not confuse names sharing a suffix', () => {
    document.cookie = 'mylang=fr; path=/'
    expect(cookieStorage('lang').get()).toBeNull()
  })
  it('writes the expected attributes', () => {
    const writes: string[] = []
    withCookieJar({ get: () => '', set: (v: string) => void writes.push(v) }, () => {
      cookieStorage('lang').set('es')
      cookieStorage('lang', { maxAge: 10, path: '/a', sameSite: 'none' }).set('es')
    })
    expect(writes[0]).toBe('lang=es; Max-Age=31536000; Path=/; SameSite=Lax')
    expect(writes[1]).toBe('lang=es; Max-Age=10; Path=/a; SameSite=None; Secure')
  })
  it('clearValue removes the cookie; other values are written', async () => {
    const s = cookieStorage('lang', { clearValue: 'system' })
    s.set('es')
    expect(s.get()).toBe('es')
    s.set('system')
    // happy-dom drops a `Max-Age=0` cookie on the next millisecond.
    await vi.waitFor(() => expect(document.cookie).not.toContain('lang='))
    expect(s.get()).toBeNull()
  })
  it('clearValue expires the cookie on the path it was written with', () => {
    const writes: string[] = []
    withCookieJar({ get: () => '', set: (v: string) => void writes.push(v) }, () => {
      cookieStorage('lang', { path: '/a', sameSite: 'none', clearValue: 'system' }).set('system')
    })
    expect(writes).toEqual(['lang=; Max-Age=0; Path=/a; SameSite=None; Secure'])
  })
  it('choosing automatic in a store clears the cookie and still means automatic on the next load', async () => {
    const make = () => createLocaleStore({
      available: ['en', 'es'],
      storage: cookieStorage('lang', { clearValue: 'system' }),
      preferences: () => ['es'],
      documentLang: false,
    })
    const store = make()
    store.setLocale('en')
    expect(document.cookie).toContain('lang=en')
    store.setLocale('system')
    await vi.waitFor(() => expect(document.cookie).not.toContain('lang='))
    expect(make().getState()).toEqual({ locale: 'es', preference: 'system' })
  })
  it('swallows errors', () => {
    withCookieJar({ get: () => { throw new Error('x') }, set: () => { throw new Error('x') } }, () => {
      const s = cookieStorage('lang')
      expect(s.get()).toBeNull()
      expect(() => s.set('es')).not.toThrow()
    })
  })
})

describe('extensionStorage', () => {
  it('round-trips in local and sync', async () => {
    stubExtension()
    const l = extensionStorage('lang')
    const sy = extensionStorage('lang', 'sync')
    expect(await l.get()).toBeNull()
    await l.set('es')
    expect(await l.get()).toBe('es')
    expect(await sy.get()).toBeNull()
    await sy.set('fr')
    expect(await sy.get()).toBe('fr')
  })
  it('watches by key and area', async () => {
    stubExtension()
    const l = extensionStorage('lang')
    const seen: unknown[] = []
    const off = l.watch!((v) => seen.push(v))
    await l.set('es')
    await extensionStorage('lang', 'sync').set('fr')
    await extensionStorage('other').set('x')
    off()
    await l.set('de')
    expect(seen).toEqual(['es'])
  })
  it('works without the API', async () => {
    const s = extensionStorage('lang')
    expect(await s.get()).toBeNull()
    await expect(Promise.resolve(s.set('es'))).resolves.toBeUndefined()
    expect(s.watch!(() => {})).toBeTypeOf('function')
  })
  it('uses the API object passed in, without globals', async () => {
    const data: Record<string, unknown> = {}
    const fakeApi = {
      storage: {
        local: {
          get: async (k: string) => (k in data ? { [k]: data[k] } : {}),
          set: async (o: Record<string, unknown>) => { Object.assign(data, o) },
        },
      },
    }
    const s = extensionStorage('k', 'local', fakeApi)
    expect(await s.get()).toBeNull()
    await s.set('v')
    expect(data).toEqual({ k: 'v' })
    expect(await s.get()).toBe('v')
  })
  it('swallows rejections', async () => {
    g.browser = { storage: { local: { get: async () => { throw new Error('x') }, set: async () => { throw new Error('x') } } } }
    const s = extensionStorage('lang')
    expect(await s.get()).toBeNull()
    await expect(Promise.resolve(s.set('es'))).resolves.toBeUndefined()
  })

  describe('clearValue', () => {
    function fakeApi(removeImpl?: () => Promise<void>) {
      const data: Record<string, unknown> = {}
      const listeners = new Set<(c: any, area: string) => void>()
      const removed: string[] = []
      const api = {
        storage: {
          local: {
            get: async (k: string) => (k in data ? { [k]: data[k] } : {}),
            set: async (o: Record<string, unknown>) => {
              for (const [k, v] of Object.entries(o)) {
                const oldValue = data[k]
                data[k] = v
                listeners.forEach((l) => l({ [k]: { oldValue, newValue: v } }, 'local'))
              }
            },
            remove: async (k: string) => {
              removed.push(k)
              if (removeImpl) await removeImpl()
              const oldValue = data[k]
              delete data[k]
              listeners.forEach((l) => l({ [k]: { oldValue } }, 'local'))
            },
          },
          onChanged: {
            addListener: (l: any) => listeners.add(l),
            removeListener: (l: any) => listeners.delete(l),
          },
        },
      }
      return { api, data, removed }
    }

    it('removes the key instead of writing the clear value', async () => {
      const { api, data, removed } = fakeApi()
      const s = extensionStorage('k', 'local', api, { clearValue: 'browser' })
      await s.set('es')
      expect(data).toEqual({ k: 'es' })
      await s.set('browser')
      expect(data).toEqual({})
      expect(removed).toEqual(['k'])
      expect(await s.get()).toBeNull()
    })
    it('watch emits undefined when the key is removed', async () => {
      const { api } = fakeApi()
      const s = extensionStorage('k', 'local', api, { clearValue: 'browser' })
      await s.set('es')
      const seen: unknown[] = []
      s.watch!((v) => seen.push(v))
      await s.set('browser')
      expect(seen).toEqual([undefined])
    })
    it('ignores a failing remove', async () => {
      const { api } = fakeApi(async () => { throw new Error('x') })
      const s = extensionStorage('k', 'local', api, { clearValue: 'browser' })
      await expect(Promise.resolve(s.set('browser'))).resolves.toBeUndefined()
    })
    it('without clearValue the value is written as before', async () => {
      const { api, data, removed } = fakeApi()
      await extensionStorage('k', 'local', api).set('browser')
      expect(data).toEqual({ k: 'browser' })
      expect(removed).toEqual([])
    })
    it('an external removal sends the store back to automatic', async () => {
      const { api, data } = fakeApi()
      data.k = 'es'
      const storage = extensionStorage('k', 'local', api, { clearValue: 'browser' })
      const store = createLocaleStore({ available: ['en', 'es'], systemValue: 'browser', storage })
      await store.ready
      expect(store.getState().preference).toBe('es')
      await api.storage.local.remove('k')
      expect(store.getState().preference).toBe('browser')
      store.destroy()
    })
    it('a store with systemValue removes the key for automatic and writes other languages', async () => {
      const { api, data } = fakeApi()
      const store = createLocaleStore({
        available: ['en', 'es'],
        systemValue: 'browser',
        storage: extensionStorage('k', 'local', api, { clearValue: 'browser' }),
      })
      await store.ready
      store.setLocale('es')
      await new Promise((r) => setTimeout(r, 0))
      expect(data).toEqual({ k: 'es' })
      let notified = 0
      store.subscribe(() => notified++)
      store.setLocale('browser')
      await new Promise((r) => setTimeout(r, 0))
      expect(notified).toBe(1)
      expect(data).toEqual({})
      expect(store.getState().preference).toBe('browser')
      store.setLocale('en')
      await new Promise((r) => setTimeout(r, 0))
      expect(data).toEqual({ k: 'en' })
      store.destroy()
    })
  })
})

describe('fieldStorage', () => {
  it('keeps other fields on set', async () => {
    const base = memoryStorage<Record<string, unknown>>({ theme: 'dark' })
    const f = fieldStorage(base, 'language')
    expect(await f.get()).toBeNull()
    await f.set('es')
    expect(base.get()).toEqual({ theme: 'dark', language: 'es' })
    expect(await f.get()).toBe('es')
  })
  it('returns null for non-string fields', async () => {
    const f = fieldStorage(memoryStorage<Record<string, unknown>>({ language: 5 }), 'language')
    expect(await f.get()).toBeNull()
  })
  it('watch fires only when the field changes', async () => {
    const base = memoryStorage<Record<string, unknown>>({ theme: 'dark' })
    const f = fieldStorage(base, 'language')
    const seen: unknown[] = []
    const off = f.watch!((v) => seen.push(v))
    base.set({ theme: 'light' })
    base.set({ theme: 'light', language: 'es' })
    base.set({ theme: 'dark', language: 'es' })
    base.set({ theme: 'dark', language: 'fr' })
    off()
    base.set({ language: 'de' })
    expect(seen).toEqual(['es', 'fr'])
  })
  it('works over extension storage', async () => {
    stubExtension()
    const base = extensionStorage<Record<string, unknown>>('settings')
    await base.set({ theme: 'dark' })
    const f = fieldStorage(base, 'language')
    const seen: unknown[] = []
    f.watch!((v) => seen.push(v))
    await f.set('es')
    expect(await base.get()).toEqual({ theme: 'dark', language: 'es' })
    expect(seen).toEqual(['es'])
  })
  it('seeds defaults when the settings object does not exist yet', async () => {
    const base = memoryStorage<Record<string, unknown>>()
    const defaults = { theme: 'dark' }
    const f = fieldStorage(base, 'language', { defaults })
    expect(await f.get()).toBeNull()
    await f.set('es')
    expect(base.get()).toEqual({ theme: 'dark', language: 'es' })
    expect(base.get()).not.toBe(defaults)
    expect(defaults).toEqual({ theme: 'dark' })
  })
  it('ignores defaults when the settings object already exists', async () => {
    const base = memoryStorage<Record<string, unknown>>({ volume: 1 })
    const f = fieldStorage(base, 'language', { defaults: { theme: 'dark' } })
    await f.set('es')
    expect(base.get()).toEqual({ volume: 1, language: 'es' })
  })
  it('writes only the field without options, as in 0.1.0', async () => {
    const base = memoryStorage<Record<string, unknown>>()
    await fieldStorage(base, 'language').set('es')
    expect(base.get()).toEqual({ language: 'es' })
  })
  it('swallows errors', async () => {
    const bad: any = { get: () => { throw new Error('x') }, set: () => { throw new Error('x') } }
    const f = fieldStorage(bad, 'language')
    expect(await f.get()).toBeNull()
    await expect(Promise.resolve(f.set('es'))).resolves.toBeUndefined()
  })
})
