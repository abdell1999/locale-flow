import { Window } from 'happy-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, ref, type App, type Ref } from 'vue'
import { useLocale, type UseLocale } from 'locale-flow/vue'

const state = vi.hoisted(() => ({
  config: { public: {} as Record<string, unknown> },
}))

vi.mock('#app', () => ({
  defineNuxtPlugin: (fn: unknown) => fn,
  useRuntimeConfig: () => state.config,
}))

import plugin from '../../src/nuxt/runtime/plugin'

type Hook = () => unknown

function clearCookies() {
  document.cookie.split(';').forEach((c) => {
    const n = c.split('=')[0].trim()
    if (n) document.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  })
}

function cookieValue(name: string): string | undefined {
  for (const part of document.cookie.split(';')) {
    const [k, v] = part.split('=')
    if (k?.trim() === name) return decodeURIComponent((v ?? '').trim())
  }
  return undefined
}

function setLanguages(list: string[]) {
  Object.defineProperty(globalThis.navigator, 'languages', { value: list, configurable: true })
}

type PluginDef = { name: string; dependsOn: string[]; setup(app: unknown): void }
const def = plugin as unknown as PluginDef

type FakeRoute = { path: string; meta?: Record<string, unknown> }

function setup(
  opts: {
    locale?: string
    codes?: string[] | Ref<string[]>
    i18n?: false
    server?: boolean
    rejectFirst?: boolean
    /** `nuxtApp.payload.serverRendered`; left out, there is no payload. */
    serverRendered?: boolean
    /** `nuxtApp.$router.currentRoute`; left out, there is no router. */
    route?: Ref<FakeRoute>
    /** Replaces $i18n.setLocale (it must still set `locale`). */
    setLocaleImpl?: (code: string, locale: Ref<string>) => Promise<void>
  } = {},
) {
  const hooks: Record<string, Hook[]> = {}
  const locale = ref(opts.locale ?? 'es')
  let rejectNext = !!opts.rejectFirst
  const setLocale = vi.fn(async (code: string) => {
    if (opts.setLocaleImpl) return opts.setLocaleImpl(code, locale)
    if (rejectNext) {
      rejectNext = false
      throw new Error('messages failed to load')
    }
    locale.value = code
  })
  const i18n = { localeCodes: opts.codes ?? ['es', 'en'], locale, setLocale }
  let api!: UseLocale
  const vueApp = createApp(
    defineComponent({
      setup() {
        api = useLocale()
        return () => h('div')
      },
    }),
  )
  const nuxtApp = {
    vueApp,
    ...(opts.i18n === false ? {} : { $i18n: i18n }),
    ...(opts.server ? { ssrContext: {} } : {}),
    ...(opts.serverRendered === undefined ? {} : { payload: { serverRendered: opts.serverRendered } }),
    ...(opts.route ? { $router: { currentRoute: opts.route } } : {}),
    hook: (name: string, fn: Hook) => {
      ;(hooks[name] ||= []).push(fn)
    },
  }
  def.setup(nuxtApp)
  const created = async () => {
    for (const fn of hooks['app:created'] ?? []) await fn()
  }
  const mounted = async () => {
    for (const fn of hooks['app:mounted'] ?? []) await fn()
  }
  apps.push(vueApp)
  const mount = () => vueApp.mount(document.createElement('div'))
  /** What Nuxt does on the client: plugins, app:created, mount, app:mounted. */
  const boot = async () => {
    await created()
    mount()
    await mounted()
  }
  return { hooks, locale, setLocale, created, mounted, mount, boot, get api() { return api } }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

/** Every app the helper made; unmounted after each test so their <html> observers stop. */
const apps: App[] = []

// Node 26 defines a global `localStorage` getter that shadows happy-dom's; install a real one.
const realStorage = new Window().localStorage

let languages: PropertyDescriptor | undefined
beforeEach(() => {
  languages = Object.getOwnPropertyDescriptor(globalThis.navigator, 'languages')
  vi.stubGlobal('localStorage', realStorage)
  clearCookies()
  localStorage.clear()
  state.config.public = { localeFlow: { mode: 'after-hydration', storage: 'cookie', key: 'locale-flow' } }
  setLanguages(['en-GB'])
})
afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      if (!app._container) app.mount(document.createElement('div'))
      app.unmount()
    } catch {
      // an app without $i18n has no useLocale() to mount
    }
  }
  if (languages) Object.defineProperty(globalThis.navigator, 'languages', languages)
  else delete (globalThis.navigator as { languages?: unknown }).languages
  clearCookies()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('nuxt runtime plugin, after-hydration', () => {
  it('switches to the browser language only after app:mounted', async () => {
    const t = setup()
    await flush()
    expect(t.setLocale).not.toHaveBeenCalled()
    await t.mounted()
    expect(t.setLocale).toHaveBeenCalledTimes(1)
    expect(t.setLocale).toHaveBeenCalledWith('en')
  })

  it('keeps the prerendered locale when the saved cookie matches it', async () => {
    document.cookie = 'locale-flow=es; path=/'
    const t = setup()
    await t.mounted()
    expect(t.setLocale).not.toHaveBeenCalled()
  })

  it('reads localStorage with storage: localStorage and a custom key', async () => {
    state.config.public = { localeFlow: { mode: 'after-hydration', storage: 'localStorage', key: 'lang' } }
    localStorage.setItem('lang', 'es')
    const t = setup()
    await t.mounted()
    expect(t.setLocale).not.toHaveBeenCalled()
  })

  it('accepts localeCodes as a ref', async () => {
    const t = setup({ codes: ref(['es', 'en']) })
    await t.mounted()
    expect(t.setLocale).toHaveBeenCalledWith('en')
  })

  it('persists later $i18n.locale changes without echoing them back', async () => {
    const t = setup()
    await t.mounted()
    t.setLocale.mockClear()
    t.locale.value = 'es'
    expect(cookieValue('locale-flow')).toBe('es')
    expect(t.setLocale).not.toHaveBeenCalled()
  })

  it('ignores $i18n.locale values that are not available', async () => {
    const t = setup()
    await t.mounted()
    expect(() => {
      t.locale.value = 'fr'
    }).not.toThrow()
    expect(cookieValue('locale-flow')).toBeUndefined()
  })

  it('provides useLocale() and forwards its changes to $i18n.setLocale', async () => {
    const t = setup()
    t.mount()
    await t.mounted()
    expect(t.api.locale.value).toBe('en')
    t.setLocale.mockClear()
    t.api.setLocale('es')
    expect(t.setLocale).toHaveBeenCalledWith('es')
    expect(cookieValue('locale-flow')).toBe('es')
  })

  it('does not set <html lang> itself', async () => {
    document.documentElement.removeAttribute('lang')
    const t = setup()
    await t.mounted()
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
  })

  it('useLocale() reports $i18n.locale until app:mounted, then the store', async () => {
    const t = setup()
    t.mount()
    await flush()
    expect(t.api.locale.value).toBe('es')
    await t.mounted()
    expect(t.api.locale.value).toBe('en')
    expect(t.api.options.value.map((o) => o.code)).toEqual(['es', 'en'])
  })

  it('after a failed initial setLocale, choosing the store locale in a switcher is still saved', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = setup({ rejectFirst: true })
    t.mount()
    await t.mounted()
    expect(error).toHaveBeenCalledTimes(1)
    expect(t.locale.value).toBe('es')
    expect(t.api.locale.value).toBe('es')
    t.locale.value = 'en'
    expect(cookieValue('locale-flow')).toBe('en')
    await flush()
    expect(t.api.locale.value).toBe('en')
  })

  it('defaults to after-hydration when runtimeConfig has no localeFlow entry', async () => {
    state.config.public = {}
    const t = setup()
    await t.mounted()
    expect(t.setLocale).toHaveBeenCalledWith('en')
  })
})

describe('nuxt runtime plugin, prefix', () => {
  beforeEach(() => {
    state.config.public = { localeFlow: { mode: 'prefix', storage: 'cookie', key: 'locale-flow' } }
  })

  it('never calls setLocale at start', async () => {
    const t = setup()
    await t.mounted()
    await flush()
    expect(t.setLocale).not.toHaveBeenCalled()
    expect(cookieValue('locale-flow')).toBeUndefined()
  })

  it('persists a later locale change', async () => {
    const t = setup()
    await t.mounted()
    t.locale.value = 'en'
    expect(cookieValue('locale-flow')).toBe('en')
    t.locale.value = 'es'
    expect(cookieValue('locale-flow')).toBe('es')
    expect(t.setLocale).not.toHaveBeenCalled()
  })

  it('useLocale() mirrors the URL locale; its setLocale only persists', async () => {
    const t = setup()
    t.mount()
    await t.mounted()
    expect(t.api.locale.value).toBe('es')
    t.api.setLocale('en')
    expect(cookieValue('locale-flow')).toBe('en')
    expect(t.setLocale).not.toHaveBeenCalled()
    expect(t.api.locale.value).toBe('es')
    t.locale.value = 'en'
    expect(t.api.locale.value).toBe('en')
  })
})

describe('nuxt runtime plugin, declaration', () => {
  it('is named and runs after the @nuxtjs/i18n plugin', () => {
    expect(def.name).toBe('locale-flow')
    expect(def.dependsOn).toEqual(['i18n:plugin'])
  })
})

describe('nuxt runtime plugin on the server', () => {
  it('provides useLocale() from $i18n without touching storage or hooks', () => {
    state.config.public = { localeFlow: { mode: 'after-hydration', storage: 'localStorage', key: 'lang' } }
    const getItem = vi.spyOn(realStorage, 'getItem')
    const t = setup({ server: true, locale: 'es' })
    expect(() => t.mount()).not.toThrow()
    expect(t.api.locale.value).toBe('es')
    expect(t.api.preference.value).toBe('system')
    expect(() => t.api.setLocale('en')).not.toThrow()
    expect(t.api.locale.value).toBe('es')
    expect(t.setLocale).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()
    expect(t.hooks['app:mounted']).toBeUndefined()
  })

  it('useLocale().setLocale returns a resolved promise on the server and the client', async () => {
    const server = setup({ server: true, locale: 'es' })
    server.mount()
    await expect(server.api.setLocale('en')).resolves.toBeUndefined()
    const client = setup()
    client.mount()
    await client.mounted()
    await expect(client.api.setLocale('es')).resolves.toBeUndefined()
  })
})

describe('nuxt runtime plugin without @nuxtjs/i18n', () => {
  it('warns and does nothing else', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup({ i18n: false })
    expect(warn).toHaveBeenCalledWith('locale-flow: @nuxtjs/i18n not found; the locale-flow Nuxt module needs it')
    expect(t.hooks['app:mounted']).toBeUndefined()
  })
})

describe('fix wave: nuxt preference and hydration', () => {
  it('after-hydration: preference reports systemValue until app:mounted, then the saved value', async () => {
    document.cookie = 'locale-flow=es; path=/'
    const t = setup()
    t.mount()
    await flush()
    expect(t.api.preference.value).toBe('system')
    await t.mounted()
    expect(t.api.preference.value).toBe('es')
  })

  it('prefix: preference reports systemValue until app:mounted, then the saved value', async () => {
    state.config.public = { localeFlow: { mode: 'prefix', storage: 'cookie', key: 'locale-flow', systemValue: 'auto' } }
    document.cookie = 'locale-flow=en; path=/'
    const t = setup()
    t.mount()
    await flush()
    expect(t.api.preference.value).toBe('auto')
    await t.mounted()
    expect(t.api.preference.value).toBe('en')
  })

  it('useLocale() exposes systemValue on client and server', () => {
    state.config.public = { localeFlow: { mode: 'after-hydration', storage: 'cookie', key: 'locale-flow', systemValue: 'auto' } }
    const client = setup()
    client.mount()
    expect(client.api.systemValue).toBe('auto')
    const server = setup({ server: true })
    server.mount()
    expect(server.api.systemValue).toBe('auto')
  })
})

describe('nuxt runtime plugin, nuxtApp.$localeFlow', () => {
  it('setup() provides localeFlow, the useLocale() handle', () => {
    const nuxtApp = {
      vueApp: createApp({}),
      $i18n: { localeCodes: ['es', 'en'], locale: ref('es'), setLocale: vi.fn() },
      hook: () => {},
    }
    const result = (plugin as unknown as { setup(app: unknown): unknown }).setup(nuxtApp) as {
      provide?: { localeFlow?: UseLocale }
    }
    expect(typeof result.provide?.localeFlow?.setLocale).toBe('function')
    expect(result.provide?.localeFlow?.locale.value).toBe('es')
  })
})

describe('after-hydration in an app that was not server-rendered (ssr: false)', () => {
  it('applies the browser language at app:created, before the app mounts', async () => {
    const t = setup({ serverRendered: false })
    await t.created()
    expect(t.setLocale).toHaveBeenCalledTimes(1)
    expect(t.setLocale).toHaveBeenCalledWith('en')
    expect(t.locale.value).toBe('en')
    t.setLocale.mockClear()
    t.mount()
    await t.mounted()
    expect(t.setLocale).not.toHaveBeenCalled()
  })

  it('applies the saved choice before mount', async () => {
    setLanguages(['es-ES'])
    document.cookie = 'locale-flow=en; path=/'
    const t = setup({ serverRendered: false })
    await t.created()
    expect(t.setLocale).toHaveBeenCalledWith('en')
  })

  it('app:created waits until $i18n.setLocale has loaded the messages', async () => {
    let finish!: () => void
    const t = setup({
      serverRendered: false,
      setLocaleImpl: (code, locale) =>
        new Promise<void>((resolve) => {
          finish = () => {
            locale.value = code
            resolve()
          }
        }),
    })
    let done = false
    const created = t.created().then(() => {
      done = true
    })
    await flush()
    expect(t.setLocale).toHaveBeenCalledWith('en')
    expect(done).toBe(false)
    finish()
    await created
    expect(done).toBe(true)
  })

  it('sets <html lang dir> before mount', async () => {
    document.documentElement.removeAttribute('lang')
    document.documentElement.removeAttribute('dir')
    setLanguages(['ar-EG'])
    const t = setup({ serverRendered: false, codes: ['es', 'en', 'ar'] })
    await t.created()
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
    expect(document.documentElement.getAttribute('dir')).toBe('rtl')
  })

  it('keeps <html lang> in step while nobody else writes it, then leaves it to the app', async () => {
    document.documentElement.removeAttribute('lang')
    const t = setup({ serverRendered: false })
    t.mount()
    await t.created()
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    await t.api.setLocale('es')
    await flush()
    expect(document.documentElement.getAttribute('lang')).toBe('es')
    // The app's useHead takes over <html lang>.
    document.documentElement.setAttribute('lang', 'es-ES')
    await t.api.setLocale('en')
    await flush()
    expect(t.locale.value).toBe('en')
    expect(document.documentElement.getAttribute('lang')).toBe('es-ES')
  })

  it('preference and locale show the saved choice from the first render', async () => {
    document.cookie = 'locale-flow=en; path=/'
    const t = setup({ serverRendered: false })
    t.mount()
    expect(t.api.preference.value).toBe('en')
    await t.created()
    expect(t.api.locale.value).toBe('en')
    expect(t.api.preference.value).toBe('en')
  })

  it('saves later $i18n.locale changes and forwards useLocale().setLocale', async () => {
    const t = setup({ serverRendered: false })
    t.mount()
    await t.created()
    t.setLocale.mockClear()
    t.locale.value = 'es'
    expect(cookieValue('locale-flow')).toBe('es')
    expect(t.setLocale).not.toHaveBeenCalled()
    await t.api.setLocale('en')
    expect(t.setLocale).toHaveBeenCalledWith('en')
    expect(cookieValue('locale-flow')).toBe('en')
  })

  it('a server-rendered or prerendered app still waits for app:mounted', async () => {
    for (const serverRendered of [true, undefined]) {
      clearCookies()
      const t = setup({ serverRendered })
      t.mount()
      await t.created()
      expect(t.setLocale).not.toHaveBeenCalled()
      expect(t.api.preference.value).toBe('system')
      await t.mounted()
      expect(t.setLocale).toHaveBeenCalledWith('en')
    }
  })

  // With `ssr: false` for the whole app Nuxt leaves out the plugin that reads the payload, so
  // `serverRendered` never reaches the client and only the page itself tells.
  it("reads it from the page's __NUXT_DATA__ when the payload does not say", async () => {
    for (const ssr of ['false', 'true']) {
      clearCookies()
      document.documentElement.setAttribute('lang', 'es')
      const data = document.createElement('script')
      data.id = '__NUXT_DATA__'
      data.type = 'application/json'
      data.dataset.ssr = ssr
      document.body.append(data)
      try {
        const t = setup()
        await t.created()
        expect(t.locale.value, `data-ssr="${ssr}"`).toBe(ssr === 'false' ? 'en' : 'es')
        expect(document.documentElement.getAttribute('lang')).toBe(ssr === 'false' ? 'en' : 'es')
      } finally {
        data.remove()
        document.documentElement.removeAttribute('lang')
        document.documentElement.removeAttribute('dir')
      }
    }
  })

  it('prefix mode is unchanged', async () => {
    state.config.public = { localeFlow: { mode: 'prefix', storage: 'cookie', key: 'locale-flow' } }
    const t = setup({ serverRendered: false })
    await t.boot()
    expect(t.setLocale).not.toHaveBeenCalled()
  })
})

describe('after-hydration on pinned routes (definePageMeta({ localeFlow: { pinned: true } }))', () => {
  const pinned = (path: string): FakeRoute => ({ path, meta: { localeFlow: { pinned: true } } })
  const free = (path: string): FakeRoute => ({ path, meta: {} })

  it('does not switch the locale when the app lands on a pinned route', async () => {
    const route = ref(pinned('/convertir/pdf-a-word'))
    const t = setup({ route })
    t.mount()
    await t.mounted()
    expect(t.setLocale).not.toHaveBeenCalled()
    expect(t.api.locale.value).toBe('es')
  })

  it('does not save the locale a pinned page sets', async () => {
    const route = ref(pinned('/en'))
    const t = setup({ route })
    await t.mounted()
    t.locale.value = 'en' // the page's own useForceLocale
    expect(cookieValue('locale-flow')).toBeUndefined()
    expect(t.setLocale).not.toHaveBeenCalled()
  })

  it('useLocale().setLocale on a pinned page saves the choice without switching the page', async () => {
    const route = ref(pinned('/convertir/pdf-a-word'))
    const t = setup({ route })
    t.mount()
    await t.mounted()
    await t.api.setLocale('en')
    await flush()
    expect(cookieValue('locale-flow')).toBe('en')
    expect(t.api.preference.value).toBe('en')
    expect(t.setLocale).not.toHaveBeenCalled()
    expect(t.api.locale.value).toBe('es')
  })

  it('leaving a pinned route applies the saved choice', async () => {
    document.cookie = 'locale-flow=en; path=/'
    const route = ref(pinned('/convertir/pdf-a-word'))
    const t = setup({ route })
    t.mount()
    await t.mounted()
    expect(t.setLocale).not.toHaveBeenCalled()
    route.value = free('/')
    await flush()
    expect(t.setLocale).toHaveBeenCalledWith('en')
    expect(t.api.locale.value).toBe('en')
    expect(cookieValue('locale-flow')).toBe('en')
  })

  it('leaving a pinned route applies the browser language when nothing is saved', async () => {
    const route = ref(pinned('/convertir/pdf-a-word'))
    const t = setup({ route })
    await t.mounted()
    route.value = free('/')
    await flush()
    expect(t.setLocale).toHaveBeenCalledWith('en')
    expect(cookieValue('locale-flow')).toBeUndefined()
  })

  it('entering a pinned route: the page locale is neither saved nor overridden', async () => {
    const route = ref(free('/'))
    const t = setup({ route })
    t.mount()
    await t.mounted()
    expect(t.locale.value).toBe('en')
    t.setLocale.mockClear()
    route.value = pinned('/convertir/pdf-a-word')
    await flush()
    t.locale.value = 'es' // the page's own useForceLocale
    await flush()
    expect(t.locale.value).toBe('es')
    expect(t.setLocale).not.toHaveBeenCalled()
    expect(cookieValue('locale-flow')).toBeUndefined()
    expect(t.api.locale.value).toBe('es')
  })

  it('routes without the flag behave as before', async () => {
    const route = ref<FakeRoute>({ path: '/', meta: { localeFlow: { pinned: false } } })
    const t = setup({ route })
    await t.mounted()
    expect(t.setLocale).toHaveBeenCalledWith('en')
  })

  it('ssr: false app landing on a pinned route: nothing applied before mount, <html lang> left to the page', async () => {
    document.documentElement.removeAttribute('lang')
    const route = ref(pinned('/en'))
    const t = setup({ route, serverRendered: false, locale: 'es' })
    await t.boot()
    expect(t.setLocale).not.toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('lang')).toBe(false)
    route.value = free('/')
    await flush()
    expect(t.setLocale).toHaveBeenCalledWith('en')
  })

  it('prefix mode ignores the flag and saves the route locale', async () => {
    state.config.public = { localeFlow: { mode: 'prefix', storage: 'cookie', key: 'locale-flow' } }
    const route = ref(pinned('/en/'))
    const t = setup({ route })
    await t.mounted()
    t.locale.value = 'en'
    expect(cookieValue('locale-flow')).toBe('en')
  })
})

describe('review fixes: <html lang dir> ownership and boot timeout in an ssr: false app', () => {
  const pinned = (path: string): FakeRoute => ({ path, meta: { localeFlow: { pinned: true } } })
  const free = (path: string): FakeRoute => ({ path, meta: {} })
  const html = document.documentElement
  beforeEach(() => {
    html.removeAttribute('lang')
    html.removeAttribute('dir')
  })

  it('writes lang again after a pinned page whose head removed it on leaving', async () => {
    const route = ref(free('/'))
    const t = setup({ serverRendered: false, route })
    await t.boot()
    expect(html.getAttribute('lang')).toBe('en')
    route.value = pinned('/es')
    await flush()
    html.setAttribute('lang', 'es') // the pinned page's useHead
    await flush()
    route.value = free('/')
    html.removeAttribute('lang') // unhead removes it when the page unmounts
    await flush()
    expect(html.getAttribute('lang')).toBe('en')
    await t.api.setLocale('es')
    await flush()
    expect(html.getAttribute('lang')).toBe('es')
  })

  it("an app's own lang on an unpinned page still wins", async () => {
    const t = setup({ serverRendered: false })
    await t.boot()
    html.setAttribute('lang', 'en-GB')
    await flush()
    await t.api.setLocale('es')
    await flush()
    expect(html.getAttribute('lang')).toBe('en-GB')
  })

  it('dir follows the lang the app wrote once the app owns lang', async () => {
    setLanguages(['ar'])
    const t = setup({ serverRendered: false, codes: ['es', 'en', 'ar'] })
    await t.boot()
    expect(html.getAttribute('dir')).toBe('rtl')
    html.setAttribute('lang', 'es-ES') // the app's useHead takes over lang, not dir
    await flush()
    expect(html.getAttribute('dir')).toBe('ltr')
  })

  it('leaves a dir the app wrote alone', async () => {
    const t = setup({ serverRendered: false })
    await t.boot()
    html.setAttribute('dir', 'rtl')
    html.setAttribute('lang', 'en-x-test')
    await flush()
    expect(html.getAttribute('dir')).toBe('rtl')
  })

  it('first route pinned: lang is written after leaving it', async () => {
    const route = ref(pinned('/en'))
    const t = setup({ serverRendered: false, route, locale: 'es' })
    await t.boot()
    expect(html.hasAttribute('lang')).toBe(false)
    t.locale.value = 'en' // the page's own locale
    route.value = free('/')
    await flush()
    await flush()
    expect(t.setLocale).not.toHaveBeenCalled() // en is already shown
    expect(html.getAttribute('lang')).toBe('en')
  })

  it('a failed boot setLocale still writes the lang that is shown, and later switches update it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = setup({ serverRendered: false, rejectFirst: true })
    await t.boot()
    expect(html.getAttribute('lang')).toBe('es')
    await t.api.setLocale('en')
    await flush()
    expect(html.getAttribute('lang')).toBe('en')
  })

  it('mounts after 3 s when the messages hang, and switches once they arrive', async () => {
    vi.useFakeTimers()
    try {
      let finish!: () => void
      const t = setup({
        serverRendered: false,
        setLocaleImpl: (code, locale) =>
          new Promise<void>((resolve) => {
            finish = () => {
              locale.value = code
              resolve()
            }
          }),
      })
      let done = false
      void t.created().then(() => {
        done = true
      })
      await vi.advanceTimersByTimeAsync(2999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(done).toBe(true)
      t.mount()
      expect(t.locale.value).toBe('es')
      finish()
      await vi.advanceTimersByTimeAsync(0)
      expect(t.locale.value).toBe('en')
      expect(t.api.locale.value).toBe('en')
    } finally {
      vi.useRealTimers()
    }
  })
})
