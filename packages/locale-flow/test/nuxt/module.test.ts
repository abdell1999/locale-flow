import { Window } from 'happy-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const kit = vi.hoisted(() => ({
  addPlugin: vi.fn(),
  addImports: vi.fn(),
  warn: vi.fn(),
}))

vi.mock('@nuxt/kit', () => ({
  defineNuxtModule: (def: unknown) => def,
  createResolver: () => ({ resolve: (p: string) => `/pkg/dist/nuxt/${p.replace('./', '')}` }),
  addPlugin: kit.addPlugin,
  addImports: kit.addImports,
  useLogger: () => ({ warn: kit.warn }),
}))

import module, { alternateLinks, localeRedirectScript } from '../../src/nuxt/module'

type Def = {
  meta: { name: string; configKey: string }
  defaults: Record<string, unknown>
  setup(options: Record<string, unknown>, nuxt: unknown): void
}
const def = module as unknown as Def

function fakeNuxt(runtimeConfig: Record<string, unknown> = {}, vite: Record<string, unknown> = {}) {
  return { options: { runtimeConfig, vite } }
}

describe('nuxt module', () => {
  beforeEach(() => vi.clearAllMocks())

  it('declares its meta and defaults', () => {
    expect(def.meta).toMatchObject({ name: 'locale-flow', configKey: 'localeFlow' })
    expect(def.defaults).toEqual({ mode: 'after-hydration', storage: 'cookie', key: 'locale-flow' })
  })

  it('registers the runtime plugin on both sides, appended after the i18n plugin', () => {
    def.setup({ ...def.defaults }, fakeNuxt())
    expect(kit.addPlugin).toHaveBeenCalledWith({ src: '/pkg/dist/nuxt/runtime/plugin' }, { append: true })
  })

  it('adds the runtime dir to build.transpile, keeping existing entries', () => {
    const nuxt = { options: { runtimeConfig: {}, vite: {}, build: { transpile: ['other'] } } }
    def.setup({ ...def.defaults }, nuxt)
    expect(nuxt.options.build.transpile).toEqual(['other', '/pkg/dist/nuxt/runtime'])
    const bare = fakeNuxt() as { options: { build?: { transpile: unknown[] } } }
    def.setup({ ...def.defaults }, bare)
    expect(bare.options.build?.transpile).toEqual(['/pkg/dist/nuxt/runtime'])
  })

  it('auto-imports useLocale from locale-flow/vue', () => {
    def.setup({ ...def.defaults }, fakeNuxt())
    expect(kit.addImports).toHaveBeenCalledWith({ name: 'useLocale', from: 'locale-flow/vue' })
  })

  it('passes the resolved options in runtimeConfig.public.localeFlow', () => {
    const nuxt = fakeNuxt({ public: { other: 1 } })
    const options = { mode: 'prefix', storage: 'localStorage', key: 'lang', fallback: 'es', cookie: { maxAge: 60 } }
    def.setup(options, nuxt)
    expect(nuxt.options.runtimeConfig.public).toEqual({ other: 1, localeFlow: options })
  })

  it('creates runtimeConfig.public when missing', () => {
    const nuxt = fakeNuxt()
    def.setup({ ...def.defaults }, nuxt)
    expect(nuxt.options.runtimeConfig.public).toEqual({ localeFlow: def.defaults })
  })

  it('keeps locale-flow out of Vite pre-bundling so useLocale and the plugin share one module', () => {
    const nuxt = fakeNuxt({}, { optimizeDeps: { exclude: ['other'] } })
    def.setup({ ...def.defaults }, nuxt)
    expect(nuxt.options.vite).toEqual({ optimizeDeps: { exclude: ['other', 'locale-flow', 'locale-flow/vue'] } })
  })
})

describe('two-detector warning', () => {
  beforeEach(() => vi.clearAllMocks())

  function run(options: Record<string, unknown>, nuxtOptions: Record<string, unknown>) {
    def.setup({ ...def.defaults, ...options }, { options: { runtimeConfig: {}, vite: {}, ...nuxtOptions } })
  }

  it('warns once in dev, after-hydration, with detectBrowserLanguage configured', () => {
    run({}, { dev: true, i18n: { detectBrowserLanguage: { useCookie: true } } })
    expect(kit.warn).toHaveBeenCalledTimes(1)
    expect(kit.warn.mock.calls[0][0]).toContain('detectBrowserLanguage')
    expect(kit.warn).toHaveBeenCalledWith(
      'locale-flow: @nuxtjs/i18n detectBrowserLanguage is on, so two detectors pick the language. In after-hydration mode set i18n.detectBrowserLanguage to false and let locale-flow decide.',
    )
  })

  it('warns when i18n has no detectBrowserLanguage (on by default) or i18n is missing', () => {
    run({}, { dev: true, i18n: {} })
    expect(kit.warn).toHaveBeenCalledTimes(1)
    run({}, { dev: true })
    expect(kit.warn).toHaveBeenCalledTimes(2)
  })

  it('stays quiet with detectBrowserLanguage false, prefix mode or outside dev', () => {
    run({}, { dev: true, i18n: { detectBrowserLanguage: false } })
    run({ mode: 'prefix' }, { dev: true, i18n: { detectBrowserLanguage: { useCookie: true } } })
    run({}, { dev: false, i18n: { detectBrowserLanguage: { useCookie: true } } })
    expect(kit.warn).not.toHaveBeenCalled()
  })
})

function runScript(script: string, env: { languages?: string[]; language?: string; cookie?: string; saved?: Record<string, string> }) {
  const replace = vi.fn()
  const store = new Map(Object.entries(env.saved ?? {}))
  const fakeLocalStorage = { getItem: (k: string) => (store.has(k) ? store.get(k)! : null) }
  const fakeDocument = { cookie: env.cookie ?? '' }
  const fakeNavigator = { languages: env.languages, language: env.language }
  new Function('location', 'navigator', 'document', 'localStorage', script)(
    { replace },
    fakeNavigator,
    fakeDocument,
    fakeLocalStorage,
  )
  return replace
}

describe('localeRedirectScript', () => {
  it('redirects to the saved locale from localStorage', () => {
    const script = localeRedirectScript({ available: ['es', 'en'], storageKey: 'locale-flow', storage: 'localStorage' })
    const replace = runScript(script, { languages: ['en-US'], saved: { 'locale-flow': 'es' } })
    expect(replace).toHaveBeenCalledWith('/es/')
  })

  it('falls back when nothing is saved and no preference matches', () => {
    const script = localeRedirectScript({ available: ['es', 'en'], storageKey: 'locale-flow', storage: 'localStorage' })
    const replace = runScript(script, { languages: ['fr'] })
    expect(replace).toHaveBeenCalledWith('/en/')
  })

  it('reads the cookie written by cookieStorage (URI-encoded) by default', () => {
    const script = localeRedirectScript({ available: ['es', 'pt-BR'], fallback: 'es', storageKey: 'lang' })
    const replace = runScript(script, { languages: ['en'], cookie: 'other=1; lang=pt-BR; x=y' })
    expect(replace).toHaveBeenCalledWith('/pt-BR/')
    const encoded = runScript(script, { languages: ['en'], cookie: `lang=${encodeURIComponent('pt-BR')}` })
    expect(encoded).toHaveBeenCalledWith('/pt-BR/')
  })

  it('uses navigator.language when languages is missing', () => {
    const script = localeRedirectScript({ available: ['es', 'en'], storageKey: 'k' })
    expect(runScript(script, { language: 'es-MX' })).toHaveBeenCalledWith('/es/')
  })

  it('stays on base when the pick is defaultLocale (prefix_except_default)', () => {
    const script = localeRedirectScript({ available: ['es', 'en'], fallback: 'es', storageKey: 'k', defaultLocale: 'es' })
    expect(runScript(script, { languages: ['es-ES'] })).not.toHaveBeenCalled()
    expect(runScript(script, { languages: ['fr'] })).not.toHaveBeenCalled()
    expect(runScript(script, { languages: ['es'], cookie: 'k=en' })).toHaveBeenCalledWith('/en/')
    expect(runScript(script, { languages: ['en-GB'] })).toHaveBeenCalledWith('/en/')
  })

  it('prepends base and adds a missing trailing slash', () => {
    const script = localeRedirectScript({ available: ['es', 'en'], storageKey: 'k', base: '/app' })
    expect(runScript(script, { languages: ['es'] })).toHaveBeenCalledWith('/app/es/')
  })

  it('survives storage that throws', () => {
    const script = localeRedirectScript({ available: ['es', 'en'], storageKey: 'k', storage: 'localStorage' })
    const replace = vi.fn()
    new Function('location', 'navigator', 'document', 'localStorage', script)(
      { replace },
      { languages: ['es'] },
      {},
      {
        getItem() {
          throw new Error('SecurityError')
        },
      },
    )
    expect(replace).toHaveBeenCalledWith('/es/')
  })

  it('runs against the real happy-dom globals', () => {
    // Node 26 defines a global `localStorage` getter that shadows happy-dom's; install a real one.
    vi.stubGlobal('localStorage', new Window().localStorage)
    localStorage.setItem('locale-flow', 'es')
    const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    try {
      new Function(localeRedirectScript({ available: ['es', 'en'], storageKey: 'locale-flow', storage: 'localStorage' }))()
      expect(replace).toHaveBeenCalledWith('/es/')
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })

  it('escapes <, U+2028 and U+2029 in embedded values and still runs', () => {
    const key = '</script>\u2028\u2029'
    const script = localeRedirectScript({ available: ['es', 'en'], storageKey: key, storage: 'localStorage', base: '/</script>/' })
    expect(script).not.toContain('</script')
    expect(script).not.toContain('\u2028')
    expect(script).not.toContain('\u2029')
    const replace = runScript(script, { languages: ['en'], saved: { [key]: 'es' } })
    expect(replace).toHaveBeenCalledWith('/</script>/es/')
  })

  it('emits no syntax newer than ES2017 (no spread, optional chaining or ??)', () => {
    const script = localeRedirectScript({ available: ['es', 'en'], storageKey: 'k' })
    expect(script).not.toMatch(/\?\.|\?\?|\.\.\./)
  })
})

describe('alternateLinks', () => {
  const locales = [
    { code: 'es', prefix: '' },
    { code: 'en', hreflang: 'en-US', prefix: '/en' },
  ]

  it('returns one link per locale plus x-default', () => {
    expect(alternateLinks({ siteUrl: 'https://ocr.example/', path: '/about', locales, xDefault: '/about' })).toEqual([
      { rel: 'alternate', hreflang: 'es', href: 'https://ocr.example/about' },
      { rel: 'alternate', hreflang: 'en-US', href: 'https://ocr.example/en/about' },
      { rel: 'alternate', hreflang: 'x-default', href: 'https://ocr.example/about' },
    ])
  })

  it('joins parts with exactly one slash', () => {
    const links = alternateLinks({
      siteUrl: 'https://ocr.example//',
      path: '/',
      locales: [
        { code: 'es', prefix: 'es/' },
        { code: 'en', prefix: '/en/' },
      ],
      xDefault: '/',
    })
    expect(links.map((l) => l.href)).toEqual(['https://ocr.example/es/', 'https://ocr.example/en/', 'https://ocr.example/'])
  })
})
