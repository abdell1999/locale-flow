import { Window } from 'happy-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, ref, type Ref } from 'vue'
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

function setup(opts: { locale?: string; codes?: string[] | Ref<string[]>; i18n?: false } = {}) {
  const hooks: Record<string, Hook[]> = {}
  const locale = ref(opts.locale ?? 'es')
  const setLocale = vi.fn(async (code: string) => {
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
    hook: (name: string, fn: Hook) => {
      ;(hooks[name] ||= []).push(fn)
    },
  }
  ;(plugin as unknown as (app: unknown) => void)(nuxtApp)
  const mounted = async () => {
    for (const fn of hooks['app:mounted'] ?? []) await fn()
  }
  const mount = () => vueApp.mount(document.createElement('div'))
  return { hooks, locale, setLocale, mounted, mount, get api() { return api } }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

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
})

describe('nuxt runtime plugin without @nuxtjs/i18n', () => {
  it('warns and does nothing else', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup({ i18n: false })
    expect(warn).toHaveBeenCalledWith('locale-flow: @nuxtjs/i18n not found; the locale-flow Nuxt module needs it')
    expect(t.hooks['app:mounted']).toBeUndefined()
  })
})
