import { createEnvironmentInjector, Injector, runInInjectionContext, type EnvironmentInjector } from '@angular/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../../src/core/storage'
import type { LocaleStoreOptions } from '../../src/core/store'
import { injectLocale, LOCALE_FLOW, provideLocaleFlow } from '../../src/angular'

const injectors: EnvironmentInjector[] = []

afterEach(() => {
  for (const i of injectors.splice(0)) {
    if (!i.destroyed) i.destroy()
  }
  vi.restoreAllMocks()
})

function setup(extra: Partial<LocaleStoreOptions> = {}) {
  const injector = createEnvironmentInjector(
    [
      provideLocaleFlow({
        available: ['en', 'es', 'ar'],
        documentLang: false,
        preferences: () => ['es-MX', 'en'],
        storage: memoryStorage<string>(),
        ...extra,
      }),
    ],
    Injector.NULL as EnvironmentInjector,
  )
  injectors.push(injector)
  const service = runInInjectionContext(injector, () => injectLocale())
  return { injector, service }
}

describe('angular adapter', () => {
  it('exposes the detected locale, preference and options', () => {
    const { service } = setup()
    expect(service.locale()).toBe('es')
    expect(service.preference()).toBe('system')
    expect(service.options.map((o) => o.code)).toEqual(['en', 'es', 'ar'])
    expect(service.store.getState().locale).toBe('es')
  })

  it('returns the same service as the LOCALE_FLOW token', () => {
    const { injector, service } = setup()
    expect(injector.get(LOCALE_FLOW)).toBe(service)
  })

  it('setLocale updates the signals and emits on locale$', () => {
    const { service } = setup()
    const seen: string[] = []
    const sub = service.locale$.subscribe((l) => seen.push(l))
    expect(seen).toEqual(['es'])
    service.setLocale('ar')
    expect(service.locale()).toBe('ar')
    expect(service.preference()).toBe('ar')
    expect(seen).toEqual(['es', 'ar'])
    service.setLocale('system')
    expect(service.locale()).toBe('es')
    expect(service.preference()).toBe('system')
    expect(seen).toEqual(['es', 'ar', 'es'])
    sub.unsubscribe()
  })

  it('setLocale with an unknown value throws RangeError', () => {
    const { service } = setup()
    expect(() => service.setLocale('xx')).toThrow(RangeError)
  })

  it('picks up the saved value once ready', async () => {
    const storage = memoryStorage<string>()
    await storage.set('ar')
    const { service } = setup({ storage })
    await service.store.ready
    expect(service.locale()).toBe('ar')
    expect(service.preference()).toBe('ar')
  })

  it('signals are read-only', () => {
    const { service } = setup()
    expect((service.locale as unknown as { set?: unknown }).set).toBeUndefined()
    expect((service.preference as unknown as { set?: unknown }).set).toBeUndefined()
  })

  it('destroying the injector unsubscribes, destroys the store and completes locale$', () => {
    const { injector, service } = setup()
    const destroy = vi.spyOn(service.store, 'destroy')
    let completed = false
    const seen: string[] = []
    service.locale$.subscribe({ next: (l) => seen.push(l), complete: () => (completed = true) })
    injector.destroy()
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(completed).toBe(true)
    service.store.setLocale('en')
    expect(service.locale()).toBe('es')
    expect(seen).toEqual(['es'])
  })

  it('creates one store per injector', () => {
    const a = setup().service
    const b = setup().service
    expect(a.store).not.toBe(b.store)
    a.setLocale('ar')
    expect(b.locale()).toBe('es')
  })

  it('injectLocale() without provideLocaleFlow throws a readable error', () => {
    const injector = createEnvironmentInjector([], Injector.NULL as EnvironmentInjector)
    injectors.push(injector)
    expect(() => runInInjectionContext(injector, () => injectLocale())).toThrow(
      'locale-flow: injectLocale() needs provideLocaleFlow() in the providers',
    )
  })

  it('injectLocale() outside an injection context lets Angular throw', () => {
    expect(() => injectLocale()).toThrow()
  })
})

describe('fix wave: angular', () => {
  it('a re-entrant setLocale from onChange ends the signals and locale$ on the latest value', () => {
    let redirect = true
    let svc: ReturnType<typeof injectLocale> | undefined
    const { service } = setup({
      available: ['en', 'es', 'fr'],
      onChange: (s) => {
        if (s.locale === 'es' && redirect) {
          redirect = false
          svc!.setLocale('fr')
        }
      },
    })
    svc = service
    const emitted: string[] = []
    service.locale$.subscribe((l) => emitted.push(l))
    service.setLocale('es')
    expect(service.locale()).toBe('fr')
    expect(service.preference()).toBe('fr')
    expect(emitted.at(-1)).toBe('fr')
  })

  it('exposes systemValue', () => {
    expect(setup().service.systemValue).toBe('system')
    expect(setup({ systemValue: 'auto' }).service.systemValue).toBe('auto')
  })
})
