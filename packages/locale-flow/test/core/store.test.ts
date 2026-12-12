import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLocaleStore } from '../../src/core/store'
import { memoryStorage, type LocaleStorage } from '../../src/core/storage'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function delayedStorage(value: string | null, ms: number) {
  const set = vi.fn()
  const storage: LocaleStorage<string> = {
    get: () => new Promise((r) => setTimeout(() => r(value), ms)),
    set,
  }
  return { storage, set }
}

const base = { available: ['en', 'es'], documentLang: false as const }

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createLocaleStore', () => {
  it('computes the initial state synchronously from preferences', () => {
    const store = createLocaleStore({ ...base, preferences: () => ['es-ES'], storage: memoryStorage() })
    expect(store.getState()).toEqual({ locale: 'es', preference: 'system' })
  })

  it('applies an async saved value, notifies once and resolves ready', async () => {
    const { storage } = delayedStorage('en', 10)
    const store = createLocaleStore({ ...base, preferences: () => ['es-ES'], storage })
    const listener = vi.fn()
    const off = store.subscribe(listener)
    expect(store.getState().locale).toBe('es')
    const state = await store.ready
    expect(state).toEqual({ locale: 'en', preference: 'en' })
    expect(store.getState()).toEqual({ locale: 'en', preference: 'en' })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith({ locale: 'en', preference: 'en' })
    off()
  })

  it('a saved value equal to the detected locale only changes the preference', async () => {
    // Async storage: a sync one is read at creation (see "returning user" below).
    const { storage } = delayedStorage('es', 5)
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage })
    const listener = vi.fn()
    store.subscribe(listener)
    await store.ready
    expect(store.getState()).toEqual({ locale: 'es', preference: 'es' })
    // preference changed (system -> es) so one notification is expected
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('setLocale stores the available entry verbatim and system as given', async () => {
    const storage = memoryStorage<string>()
    const setSpy = vi.spyOn(storage, 'set')
    const store = createLocaleStore({ available: ['en', 'pt-BR'], documentLang: false, preferences: () => ['en'], storage })
    await store.ready
    store.setLocale('pt_br')
    expect(setSpy).toHaveBeenLastCalledWith('pt-BR')
    expect(store.getState()).toEqual({ locale: 'pt-BR', preference: 'pt-BR' })
    store.setLocale('system')
    expect(setSpy).toHaveBeenLastCalledWith('system')
    expect(store.getState()).toEqual({ locale: 'en', preference: 'system' })
  })

  it("setLocale('system') returns to the detected locale; unknown values throw RangeError", async () => {
    const storage = memoryStorage<string>('en')
    const store = createLocaleStore({ ...base, preferences: () => ['es-ES'], storage })
    await store.ready
    expect(store.getState().locale).toBe('en')
    store.setLocale('system')
    expect(storage.get()).toBe('system')
    expect(store.getState()).toEqual({ locale: 'es', preference: 'system' })
    expect(() => store.setLocale('xx')).toThrow(RangeError)
    expect(store.getState()).toEqual({ locale: 'es', preference: 'system' })
  })

  it('honours a custom systemValue', async () => {
    const storage = memoryStorage<string>()
    const store = createLocaleStore({ ...base, systemValue: 'auto', preferences: () => ['es'], storage })
    expect(store.getState().preference).toBe('auto')
    store.setLocale('en')
    store.setLocale('auto')
    expect(storage.get()).toBe('auto')
    expect(store.getState()).toEqual({ locale: 'es', preference: 'auto' })
    expect(() => store.setLocale('system')).toThrow(RangeError)
  })

  it('notifies only on change', () => {
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage: memoryStorage() })
    const listener = vi.fn()
    store.subscribe(listener)
    store.setLocale('en')
    store.setLocale('en')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('Review Focus 3: setLocale before ready wins over the late storage read', async () => {
    const { storage, set } = delayedStorage('en', 20)
    const store = createLocaleStore({ ...base, preferences: () => ['en'], storage })
    store.setLocale('es')
    expect(set).toHaveBeenCalledWith('es')
    const state = await store.ready
    expect(state).toEqual({ locale: 'es', preference: 'es' })
    await wait(30)
    expect(store.getState()).toEqual({ locale: 'es', preference: 'es' })
  })

  it('Review Focus 2: storage whose get rejects and set throws', async () => {
    const storage: LocaleStorage<string> = {
      get: () => Promise.reject(new Error('SecurityError')),
      set: () => {
        throw new Error('SecurityError')
      },
    }
    const store = createLocaleStore({ ...base, preferences: () => ['es-ES'], storage })
    expect(store.getState()).toEqual({ locale: 'es', preference: 'system' })
    await expect(store.ready).resolves.toEqual({ locale: 'es', preference: 'system' })
    store.setLocale('en')
    expect(store.getState()).toEqual({ locale: 'en', preference: 'en' })
  })

  it('survives a storage whose get throws synchronously and set rejects', async () => {
    const storage: LocaleStorage<string> = {
      get: () => {
        throw new Error('boom')
      },
      set: () => Promise.reject(new Error('boom')),
    }
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage })
    await expect(store.ready).resolves.toEqual({ locale: 'es', preference: 'system' })
    store.setLocale('en')
    await wait(0)
    expect(store.getState().locale).toBe('en')
  })

  it('survives a throwing preferences source', async () => {
    const store = createLocaleStore({
      ...base,
      preferences: () => {
        throw new Error('nope')
      },
      storage: memoryStorage(),
    })
    expect(store.getState()).toEqual({ locale: 'en', preference: 'system' })
    await store.ready
  })

  it('a throwing subscriber does not stop the next one', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage: memoryStorage() })
    const second = vi.fn()
    store.subscribe(() => {
      throw new Error('listener failed')
    })
    store.subscribe(second)
    store.setLocale('en')
    expect(second).toHaveBeenCalledWith({ locale: 'en', preference: 'en' })
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('getState returns a stable frozen snapshot until the state changes', async () => {
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage: memoryStorage() })
    const first = store.getState()
    expect(store.getState()).toBe(first)
    expect(Object.isFrozen(first)).toBe(true)
    expect(await store.ready).toBe(first)
    expect(store.getState()).toBe(first)
    const seen: unknown[] = []
    store.subscribe((s) => seen.push(s))
    store.setLocale('es') // same locale, but preference changes
    const second = store.getState()
    expect(second).not.toBe(first)
    expect(seen[0]).toBe(second)
    store.setLocale('es') // no change
    expect(store.getState()).toBe(second)
    store.setLocale('en')
    expect(store.getState()).not.toBe(second)
    expect(store.getState()).toBe(store.getState())
  })

  it('unsubscribe stops notifications', () => {
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage: memoryStorage() })
    const listener = vi.fn()
    const off = store.subscribe(listener)
    off()
    store.setLocale('en')
    expect(listener).not.toHaveBeenCalled()
  })

  it('onChange fires on each change', async () => {
    const onChange = vi.fn()
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage: memoryStorage(), onChange })
    await store.ready
    store.setLocale('en')
    store.setLocale('es')
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith({ locale: 'es', preference: 'es' })
  })

  it('storage watch updates state without writing back', async () => {
    let emit: (v: string | null | undefined) => void = () => {}
    const set = vi.fn()
    const unwatch = vi.fn()
    const storage: LocaleStorage<string> = {
      get: () => null,
      set,
      watch: (l) => {
        emit = l
        return unwatch
      },
    }
    const store = createLocaleStore({ ...base, preferences: () => ['en'], storage })
    await store.ready
    emit('es')
    expect(store.getState()).toEqual({ locale: 'es', preference: 'es' })
    emit('xx')
    expect(store.getState()).toEqual({ locale: 'en', preference: 'system' })
    emit('es')
    emit(null)
    expect(store.getState()).toEqual({ locale: 'en', preference: 'system' })
    expect(set).not.toHaveBeenCalled()
    store.destroy()
    expect(unwatch).toHaveBeenCalledTimes(1)
  })

  it('survives a storage whose watch throws', async () => {
    const storage: LocaleStorage<string> = {
      get: () => null,
      set: () => {},
      watch: () => {
        throw new Error('no watch')
      },
    }
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage })
    await expect(store.ready).resolves.toEqual({ locale: 'es', preference: 'system' })
    expect(() => store.destroy()).not.toThrow()
  })

  it('defaults to memoryStorage and browser preferences', async () => {
    const store = createLocaleStore({ available: ['en', 'es'], documentLang: false })
    await store.ready
    expect(['en', 'es']).toContain(store.getState().locale)
    store.setLocale('es')
    expect(store.getState().locale).toBe('es')
  })
})

describe('createLocaleStore documentLang', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('lang')
    document.documentElement.removeAttribute('dir')
  })

  it('applies to the global document by default, initially and on change', async () => {
    const store = createLocaleStore({ available: ['en', 'ar'], preferences: () => ['ar'], storage: memoryStorage() })
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
    expect(document.documentElement.getAttribute('dir')).toBe('rtl')
    store.setLocale('en')
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    expect(document.documentElement.getAttribute('dir')).toBe('ltr')
    await store.ready
  })

  it('async storage: <html> is untouched until the read settles, then has the saved locale', async () => {
    document.documentElement.setAttribute('lang', 'fr')
    const { storage } = delayedStorage('en', 10)
    const store = createLocaleStore({ available: ['en', 'ar'], preferences: () => ['ar'], storage })
    expect(store.getState().locale).toBe('ar')
    expect(document.documentElement.getAttribute('lang')).toBe('fr')
    await store.ready
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    expect(document.documentElement.getAttribute('dir')).toBe('ltr')
  })

  it('setLocale while the read is pending sets <html lang> even when the state does not change', async () => {
    const { storage } = delayedStorage(null, 20)
    const store = createLocaleStore({ available: ['en', 'ar'], preferences: () => ['ar'], storage })
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
    expect(store.getState()).toEqual({ locale: 'ar', preference: 'system' })
    await store.setLocale('system')
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
    expect(document.documentElement.getAttribute('dir')).toBe('rtl')
  })

  it('async storage with nothing saved: <html> gets the computed locale after ready', async () => {
    const { storage } = delayedStorage(null, 10)
    const store = createLocaleStore({ available: ['en', 'ar'], preferences: () => ['ar'], storage })
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
    await store.ready
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
  })

  it('async storage whose read rejects: <html> gets the computed locale', async () => {
    const storage: LocaleStorage<string> = { get: () => Promise.reject(new Error('boom')), set: vi.fn() }
    const store = createLocaleStore({ available: ['en', 'ar'], preferences: () => ['ar'], storage })
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
    await store.ready
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
  })

  it('async storage: setLocale before the read settles still applies the document', async () => {
    const { storage } = delayedStorage('en', 10)
    const store = createLocaleStore({ available: ['en', 'ar'], preferences: () => ['en'], storage })
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
    void store.setLocale('ar')
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
    await store.ready
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
  })

  it('documentLang: false leaves <html> untouched', async () => {
    const store = createLocaleStore({ available: ['en', 'ar'], documentLang: false, preferences: () => ['ar'], storage: memoryStorage() })
    store.setLocale('en')
    await store.ready
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
    expect(document.documentElement.hasAttribute('dir')).toBe(false)
  })

  it('uses a Document passed in', () => {
    const doc = document.implementation.createHTMLDocument('x')
    createLocaleStore({ available: ['zh_CN'], documentLang: doc, preferences: () => ['zh-CN'], storage: memoryStorage() })
    expect(doc.documentElement.getAttribute('lang')).toBe('zh-CN')
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
  })
})

describe('store.available', () => {
  it('exposes the available list', () => {
    const store = createLocaleStore({ ...base, storage: memoryStorage() })
    expect(store.available).toEqual(['en', 'es'])
    expect(createLocaleStore({ available: undefined as never, documentLang: false, storage: memoryStorage() }).available).toEqual([])
  })
})

describe('fix wave: core store', () => {
  it('a returning user with a sync storage sees the saved locale from the first getState()', async () => {
    const listener = vi.fn()
    const onChange = vi.fn()
    const store = createLocaleStore({ ...base, preferences: () => ['en-US'], storage: memoryStorage('es'), onChange })
    expect(store.getState()).toEqual({ locale: 'es', preference: 'es' })
    store.subscribe(listener)
    expect(await store.ready).toBe(store.getState())
    expect(listener).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('a sync saved value sets <html lang> once, already right', () => {
    const doc = document.implementation.createHTMLDocument('x')
    const setAttr = vi.spyOn(doc.documentElement, 'setAttribute')
    createLocaleStore({ available: ['en', 'ar'], documentLang: doc, preferences: () => ['en'], storage: memoryStorage('ar') })
    expect(doc.documentElement.getAttribute('lang')).toBe('ar')
    expect(setAttr.mock.calls.filter((c) => c[0] === 'lang')).toEqual([['lang', 'ar']])
  })

  it('an invalid sync saved value means no saved choice', () => {
    const store = createLocaleStore({ ...base, preferences: () => ['es'], storage: memoryStorage('xx') })
    expect(store.getState()).toEqual({ locale: 'es', preference: 'system' })
  })

  it('re-entrant setLocale from onChange ends with every listener and the storage on the latest value', () => {
    const storage = memoryStorage<string>()
    let redirected = false
    const store = createLocaleStore({
      available: ['en', 'es', 'fr'],
      documentLang: false,
      preferences: () => ['en'],
      storage,
      onChange: (s) => {
        if (s.locale === 'es' && !redirected) {
          redirected = true
          store.setLocale('fr')
        }
      },
    })
    const a: string[] = []
    const b: string[] = []
    store.subscribe((s) => a.push(s.locale))
    store.subscribe((s) => b.push(s.locale))
    store.setLocale('es')
    expect(store.getState().locale).toBe('fr')
    expect(a.at(-1)).toBe('fr')
    expect(b.at(-1)).toBe('fr')
    expect(storage.get()).toBe('fr')
  })

  it('re-entrant setLocale from a listener: later listeners never end on a stale value', () => {
    const storage = memoryStorage<string>()
    const store = createLocaleStore({ available: ['en', 'es', 'fr'], documentLang: false, preferences: () => ['en'], storage })
    let once = false
    store.subscribe((s) => {
      if (s.locale === 'es' && !once) {
        once = true
        store.setLocale('fr')
      }
    })
    const seen: string[] = []
    store.subscribe((s) => seen.push(s.locale))
    store.setLocale('es')
    expect(seen).toEqual(['fr'])
    expect(store.getState().locale).toBe('fr')
    expect(storage.get()).toBe('fr')
  })

  it('available is a frozen copy of the given list', () => {
    const arr = ['en', 'es']
    const store = createLocaleStore({ available: arr, documentLang: false, storage: memoryStorage() })
    arr.push('xx')
    expect(store.available).toEqual(['en', 'es'])
    expect(Object.isFrozen(store.available)).toBe(true)
    expect(() => store.setLocale('xx')).toThrow(RangeError)
  })

  it('exposes systemValue', () => {
    expect(createLocaleStore({ ...base, storage: memoryStorage() }).systemValue).toBe('system')
    expect(createLocaleStore({ ...base, systemValue: 'auto', storage: memoryStorage() }).systemValue).toBe('auto')
  })
})

/**
 * Storage shaped like chrome.storage / WXT storage items: `set` is async and
 * `watch` reports the written value when that write lands, not during `set`.
 * Each write stays pending until the test calls `land(value)` or `fail(value)`.
 */
function asyncEchoStorage() {
  let value: string | null = null
  const watchers = new Set<(v: string | null) => void>()
  const pending = new Map<string, { resolve: () => void; reject: (e: unknown) => void }>()
  const emit = (v: string | null) => {
    for (const w of watchers) w(v)
  }
  const storage: LocaleStorage<string> = {
    get: () => value,
    set: (v) =>
      new Promise<void>((resolve, reject) => {
        pending.set(v, { resolve, reject })
      }),
    watch: (l) => {
      watchers.add(l)
      return () => watchers.delete(l)
    },
  }
  return {
    storage,
    /** The write of `v` lands: the value changes, `watch` fires, then `set` resolves. */
    async land(v: string) {
      value = v
      emit(v)
      pending.get(v)?.resolve()
      pending.delete(v)
      await wait(0)
    },
    async fail(v: string) {
      pending.get(v)?.reject(new Error('quota'))
      pending.delete(v)
      await wait(0)
    },
    /** A change made by another context (tab, popup, background). */
    external(v: string | null) {
      value = v
      emit(v)
    },
  }
}

describe('createLocaleStore with an async storage echo', () => {
  const opts = { available: ['en', 'es', 'fr'], documentLang: false as const, preferences: () => ['en'] }

  it('two quick setLocale calls end on the last one; the listener never goes back', async () => {
    const fake = asyncEchoStorage()
    const store = createLocaleStore({ ...opts, storage: fake.storage })
    const seen: string[] = []
    store.subscribe((s) => seen.push(s.locale))
    store.setLocale('es')
    store.setLocale('fr')
    await fake.land('es')
    await fake.land('fr')
    expect(store.getState().locale).toBe('fr')
    expect(seen).toEqual(['es', 'fr'])
  })

  it('stays on the last setLocale when the older write lands last', async () => {
    const fake = asyncEchoStorage()
    const store = createLocaleStore({ ...opts, storage: fake.storage })
    const seen: string[] = []
    store.subscribe((s) => seen.push(s.locale))
    store.setLocale('es')
    store.setLocale('fr')
    await fake.land('fr')
    await fake.land('es')
    expect(store.getState()).toEqual({ locale: 'fr', preference: 'fr' })
    expect(seen).toEqual(['es', 'fr'])
  })

  it('applies an external change when no write is in flight', async () => {
    const fake = asyncEchoStorage()
    const store = createLocaleStore({ ...opts, storage: fake.storage })
    store.setLocale('es')
    await fake.land('es')
    fake.external('fr')
    expect(store.getState()).toEqual({ locale: 'fr', preference: 'fr' })
  })

  it('a rejected set ends its write, so later external changes apply', async () => {
    const fake = asyncEchoStorage()
    const store = createLocaleStore({ ...opts, storage: fake.storage })
    store.setLocale('es')
    await fake.fail('es')
    expect(store.getState().locale).toBe('es')
    fake.external('fr')
    expect(store.getState().locale).toBe('fr')
  })
})

describe('setLocale returns a promise', () => {
  /** A storage whose `set` stays pending until the test settles it. */
  function heldStorage() {
    const pending: { resolve: () => void; reject: (err: unknown) => void }[] = []
    const storage: LocaleStorage<string> = {
      get: () => null,
      set: () =>
        new Promise<void>((resolve, reject) => {
          pending.push({ resolve, reject })
        }),
    }
    return { storage, pending }
  }

  it('resolves with a synchronous storage', async () => {
    const store = createLocaleStore({ ...base, storage: memoryStorage() })
    const result = store.setLocale('es')
    expect(result).toBeInstanceOf(Promise)
    await expect(result).resolves.toBeUndefined()
    expect(store.getState().locale).toBe('es')
  })

  it('resolves only after an async set has resolved', async () => {
    const held = heldStorage()
    const store = createLocaleStore({ ...base, storage: held.storage })
    let done = false
    const result = store.setLocale('es').then(() => {
      done = true
    })
    expect(store.getState().locale).toBe('es')
    await wait(5)
    expect(done).toBe(false)
    held.pending[0].resolve()
    await result
    expect(done).toBe(true)
  })

  it('resolves (never rejects) when set rejects', async () => {
    const held = heldStorage()
    const store = createLocaleStore({ ...base, storage: held.storage })
    const result = store.setLocale('es')
    held.pending[0].reject(new Error('quota'))
    await expect(result).resolves.toBeUndefined()
  })

  it('resolves when set throws synchronously', async () => {
    const storage: LocaleStorage<string> = {
      get: () => null,
      set: () => {
        throw new Error('denied')
      },
    }
    const store = createLocaleStore({ ...base, storage })
    await expect(store.setLocale('es')).resolves.toBeUndefined()
    expect(store.getState().locale).toBe('es')
  })

  it('still throws RangeError synchronously for an unknown value', () => {
    const store = createLocaleStore({ ...base, storage: memoryStorage() })
    expect(() => store.setLocale('xx')).toThrow(RangeError)
  })
})
