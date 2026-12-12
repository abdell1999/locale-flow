import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Window } from 'happy-dom'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { createApp, ref } from 'vue'
import { setupLocaleFlow } from 'locale-flow/nuxt/testing'
import type { UseLocale } from 'locale-flow/vue'
import type { NuxtApp, PageMeta } from '#app'

// Paths, not URLs: happy-dom's URL is not Node's.
const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * Reads a built file of this package and every relative file it imports, transitively.
 * `toFile` maps an import specifier to the file to read (for d.ts: `x.js` -> `x.d.ts`).
 */
function builtGraph(entry: string, toFile: (rel: string) => string): Map<string, string> {
  const files = new Map<string, string>()
  const visit = (file: string) => {
    if (files.has(file)) return
    if (!existsSync(file)) throw new Error(`${file} is missing: run the build first (pnpm build, or pnpm test)`)
    // Comments dropped: the JSDoc may name #app; only code counts.
    const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    files.set(file, code)
    for (const [, rel] of code.matchAll(/(?:from|import)\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      visit(resolve(dirname(file), toFile(rel)))
    }
  }
  visit(join(pkgDir, entry))
  return files
}

let mounted: Array<() => unknown> = []

function fakeApp() {
  const locale = ref('es')
  return {
    $i18n: {
      locale,
      localeCodes: ['en', 'es'],
      setLocale: vi.fn(async (c: string) => {
        locale.value = c
      }),
    },
    vueApp: createApp({}),
    hook: (n: string, cb: () => unknown) => n === 'app:mounted' && mounted.push(cb),
  }
}

function setLanguages(list: string[]) {
  Object.defineProperty(globalThis.navigator, 'languages', { value: list, configurable: true })
}

// Node 26 defines a global `localStorage` getter that shadows happy-dom's; install a real one.
const realStorage = new Window().localStorage

let languages: PropertyDescriptor | undefined
beforeEach(() => {
  mounted = []
  languages = Object.getOwnPropertyDescriptor(globalThis.navigator, 'languages')
  vi.stubGlobal('localStorage', realStorage)
  localStorage.clear()
})
afterEach(() => {
  if (languages) Object.defineProperty(globalThis.navigator, 'languages', languages)
  else delete (globalThis.navigator as { languages?: unknown }).languages
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('locale-flow/nuxt/testing', () => {
  it('runs the plugin logic without #app and returns the handle', async () => {
    setLanguages(['en-US'])
    const app = fakeApp()
    const handle = setupLocaleFlow(app, { storage: 'localStorage', key: 'lf' }, { server: false })!
    for (const cb of mounted) await cb()
    expect(app.$i18n.setLocale).toHaveBeenCalledWith('en')
    handle.setLocale('es')
    expect(localStorage.getItem('lf')).toBe('es')
    expect(handle.preference.value).toBe('es')
  })

  it('on the server the handle is read-only', () => {
    const app = fakeApp()
    const handle = setupLocaleFlow(app, {}, { server: true })!
    expect(() => handle.setLocale('en')).not.toThrow()
    expect(handle.locale.value).toBe('es')
    expect(app.$i18n.setLocale).not.toHaveBeenCalled()
  })

  it('returns undefined without $i18n', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(setupLocaleFlow({ ...fakeApp(), $i18n: undefined }, {}, { server: false })).toBeUndefined()
  })

  it('is its own export and the built entry never imports #app or @nuxt/kit', () => {
    const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
    expect(pkg.exports['./nuxt/testing']).toEqual({
      types: './dist/nuxt/testing.d.ts',
      import: './dist/nuxt/testing.js',
    })
    // The entry and every chunk it pulls in (vitest aliases #app to a stub, so importing it proves nothing).
    const files = builtGraph('dist/nuxt/testing.js', (rel) => rel)
    for (const [file, code] of files) expect(code, file).not.toMatch(/#app|#imports|@nuxt\/kit|from ['"]nuxt/)
    expect(files.size).toBeGreaterThan(1)
  })

  it('its types never pull in module.d.ts, #app or @nuxt/schema', () => {
    const files = builtGraph('dist/nuxt/testing.d.ts', (rel) => rel.replace(/\.js$/, '.d.ts'))
    for (const [file, code] of files) {
      expect(code, file).not.toMatch(/#app|#imports|@nuxt\/schema|@nuxt\/kit|module\.js|from ['"]nuxt/)
    }
    expect(files.size).toBeGreaterThan(1)
  })

  it('types nuxtApp.$localeFlow through the module\'s #app augmentation', () => {
    expectTypeOf<NuxtApp['$localeFlow']>().toEqualTypeOf<UseLocale>()
  })

  it('types definePageMeta({ localeFlow: { pinned } }) through the module\'s PageMeta augmentation', () => {
    expectTypeOf<PageMeta['localeFlow']>().toEqualTypeOf<{ pinned?: boolean } | undefined>()
  })

  it('lands on a pinned route without switching, and applies before mount when not server-rendered', async () => {
    setLanguages(['en-US'])
    const pinnedApp = { ...fakeApp(), $router: { currentRoute: ref({ path: '/en', meta: { localeFlow: { pinned: true } } }) } }
    setupLocaleFlow(pinnedApp, { storage: 'localStorage', key: 'lf' }, { server: false })
    for (const cb of mounted) await cb()
    expect(pinnedApp.$i18n.setLocale).not.toHaveBeenCalled()

    mounted = []
    const created: Array<() => unknown> = []
    const spaApp = {
      ...fakeApp(),
      payload: { serverRendered: false },
      hook: (n: string, cb: () => unknown) => void (n === 'app:created' ? created : mounted).push(cb),
    }
    setupLocaleFlow(spaApp, { storage: 'localStorage', key: 'lf' }, { server: false })
    for (const cb of created) await cb()
    expect(spaApp.$i18n.setLocale).toHaveBeenCalledWith('en')
  })
})
