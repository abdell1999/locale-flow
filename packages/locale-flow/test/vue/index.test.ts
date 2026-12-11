import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createLocalePlugin, provideLocale, useLocale } from '../../src/vue/index'
import { createLocaleStore } from '../../src/core/store'
import { memoryStorage } from '../../src/core/storage'

const available = ['en', 'es', 'pt-BR']

function setup(opts: { legacy?: boolean; saved?: string; store?: ReturnType<typeof createLocaleStore> } = {}) {
  const storage = memoryStorage<string>(opts.saved)
  const i18n = createI18n({ legacy: opts.legacy ?? false, locale: 'fr', messages: { en: {}, es: {}, fr: {} } })
  const plugin = createLocalePlugin({
    available,
    storage,
    preferences: () => ['en'],
    documentLang: false,
    i18n: i18n as any,
    store: opts.store,
  })
  let api!: ReturnType<typeof useLocale>
  const Comp = defineComponent({
    setup() {
      api = useLocale()
      return () => h('div', api.locale.value)
    },
  })
  const wrapper = mount(Comp, { global: { plugins: [plugin] } })
  const get = () => (opts.legacy ? (i18n.global.locale as unknown as string) : (i18n.global.locale as any).value)
  const set = (v: string) => {
    if (opts.legacy) (i18n.global as any).locale = v
    else (i18n.global.locale as any).value = v
  }
  return { storage, i18n, plugin, api, wrapper, get, set }
}

afterEach(() => vi.restoreAllMocks())

describe('createLocalePlugin / useLocale', () => {
  it('writes the store locale into i18n at install time', async () => {
    const t = setup()
    expect(t.get()).toBe('en')
    expect(t.api.locale.value).toBe('en')
    expect(t.api.preference.value).toBe('system')
    t.wrapper.unmount()
  })

  it('setLocale updates i18n, the refs and storage', async () => {
    const t = setup()
    await t.plugin.store.ready
    t.api.setLocale('es')
    expect(t.get()).toBe('es')
    expect(t.api.locale.value).toBe('es')
    expect(t.api.preference.value).toBe('es')
    expect(await t.storage.get()).toBe('es')
    await nextTick()
    expect(t.wrapper.text()).toBe('es')
    t.wrapper.unmount()
  })

  it('follows the saved value once ready', async () => {
    const t = setup({ saved: 'es' })
    await t.plugin.store.ready
    expect(t.get()).toBe('es')
    expect(t.api.locale.value).toBe('es')
    t.wrapper.unmount()
  })

  it('an external i18n change updates the store and storage', async () => {
    const t = setup()
    await t.plugin.store.ready
    t.set('es')
    expect(t.plugin.store.getState().locale).toBe('es')
    expect(await t.storage.get()).toBe('es')
    expect(t.api.locale.value).toBe('es')
    t.wrapper.unmount()
  })

  it('matches external changes normalized and ignores unknown ones', async () => {
    const t = setup()
    await t.plugin.store.ready
    t.set('PT_br')
    expect(t.plugin.store.getState().locale).toBe('pt-BR')
    expect(t.get()).toBe('pt-BR')
    t.set('xx')
    expect(t.plugin.store.getState().locale).toBe('pt-BR')
    expect(t.get()).toBe('xx')
    t.wrapper.unmount()
  })

  it('does not turn a system preference into an explicit choice', async () => {
    const t = setup()
    await t.plugin.store.ready
    const set = vi.spyOn(t.plugin.store, 'setLocale')
    t.set('en')
    t.set('fr')
    t.set('en')
    expect(set).not.toHaveBeenCalled()
    expect(t.plugin.store.getState().preference).toBe('system')
    t.wrapper.unmount()
  })

  it('works with a legacy-mode i18n (string locale)', async () => {
    const t = setup({ legacy: true })
    await t.plugin.store.ready
    expect(t.get()).toBe('en')
    t.api.setLocale('es')
    expect(t.get()).toBe('es')
    t.set('pt-BR')
    expect(t.plugin.store.getState().locale).toBe('pt-BR')
    expect(await t.storage.get()).toBe('pt-BR')
    expect(t.api.locale.value).toBe('pt-BR')
    t.wrapper.unmount()
  })

  it('options lists the available locales with native names', () => {
    const t = setup()
    expect(t.api.options.value.map((o) => o.code)).toEqual(available)
    expect(t.api.options.value[1].name).toBe('Español')
    t.wrapper.unmount()
  })

  it('useLocale throws a clear error without the plugin', () => {
    const app = createApp({ render: () => null })
    expect(() => app.runWithContext(() => useLocale())).toThrow(
      'locale-flow: useLocale() needs createLocalePlugin() installed on the app',
    )
  })

  it('destroys a store it created on unmount, but not a passed one', () => {
    const own = setup()
    const destroyOwn = vi.spyOn(own.plugin.store, 'destroy')
    own.wrapper.unmount()
    expect(destroyOwn).toHaveBeenCalledTimes(1)

    const shared = createLocaleStore({ available, storage: memoryStorage<string>(), preferences: () => ['en'], documentLang: false })
    const destroyShared = vi.spyOn(shared, 'destroy')
    const t = setup({ store: shared })
    expect(t.plugin.store).toBe(shared)
    t.wrapper.unmount()
    expect(destroyShared).not.toHaveBeenCalled()
    shared.destroy()
  })

  it('stops syncing after unmount', async () => {
    const t = setup()
    await t.plugin.store.ready
    t.wrapper.unmount()
    t.set('es')
    expect(t.plugin.store.getState().locale).toBe('en')
  })
})

describe('provideLocale', () => {
  it('makes useLocale() return the given value', () => {
    const locale = computed(() => 'es')
    const value = {
      locale, preference: computed(() => 'system'), systemValue: 'system', setLocale: vi.fn(), options: computed(() => []),
    }
    let api!: ReturnType<typeof useLocale>
    const app = createApp(
      defineComponent({
        setup() {
          api = useLocale()
          return () => h('div')
        },
      }),
    )
    provideLocale(app, value)
    app.mount(document.createElement('div'))
    expect(api).toBe(value)
    app.unmount()
  })
})

describe('fix wave: vue', () => {
  function mountWith(plugin: ReturnType<typeof createLocalePlugin>) {
    let api!: ReturnType<typeof useLocale>
    const Comp = defineComponent({
      setup() {
        api = useLocale()
        return () => h('div', api.locale.value)
      },
    })
    const wrapper = mount(Comp, { global: { plugins: [plugin] } })
    return { api, wrapper }
  }

  it('a passed store needs no available: options and external i18n changes use store.available', async () => {
    const store = createLocaleStore({ available, storage: memoryStorage<string>(), preferences: () => ['en'], documentLang: false })
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {}, es: {} } })
    const plugin = createLocalePlugin({ store, i18n: i18n as any })
    const { api, wrapper } = mountWith(plugin)
    expect(api.options.value.map((o) => o.code)).toEqual(['en', 'es', 'pt-BR'])
    ;(i18n.global.locale as any).value = 'es'
    await nextTick()
    expect(store.getState().locale).toBe('es')
    wrapper.unmount()
  })

  it('a different available next to a store is ignored, so an external change never throws', async () => {
    const store = createLocaleStore({ available: ['en', 'es'], storage: memoryStorage<string>(), preferences: () => ['en'], documentLang: false })
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {}, fr: {} } })
    const plugin = createLocalePlugin({ store, available: ['en', 'fr'], i18n: i18n as any })
    const { api, wrapper } = mountWith(plugin)
    expect(api.options.value.map((o) => o.code)).toEqual(['en', 'es'])
    expect(() => {
      ;(i18n.global.locale as any).value = 'fr'
    }).not.toThrow()
    expect(store.getState().locale).toBe('en')
    wrapper.unmount()
  })

  it('useLocale exposes systemValue', () => {
    const store = createLocaleStore({ available, systemValue: 'auto', storage: memoryStorage<string>(), documentLang: false })
    const { api, wrapper } = mountWith(createLocalePlugin({ store }))
    expect(api.systemValue).toBe('auto')
    wrapper.unmount()
  })
})
