import { addImports, addPlugin, createResolver, defineNuxtModule, useLogger } from '@nuxt/kit'
// Types only; @nuxt/schema comes with nuxt and is declared as an optional peer for strict installs.
import type { NuxtModule } from '@nuxt/schema'
import type { UseLocale } from 'locale-flow/vue'
import type { LocaleFlowModuleOptions } from './options'

/** Options under `localeFlow` in `nuxt.config`. Needs `@nuxtjs/i18n`; its `localeCodes` are the available locales. */
export interface ModuleOptions extends LocaleFlowModuleOptions {}

declare module '#app' {
  interface NuxtApp {
    /** Provided by the locale-flow runtime plugin: the same handle `useLocale()` returns. */
    $localeFlow: UseLocale
  }
  interface PageMeta {
    /**
     * `pinned: true`: the page sets its own locale (for example from the URL). In after-hydration
     * mode the module neither switches the locale there nor saves the page's locale as the user's
     * choice; `useLocale().setLocale` still saves, and the choice applies once the user leaves.
     */
    localeFlow?: { pinned?: boolean }
  }
}

// Also importable from `locale-flow/nuxt/links`, which is what app code (pages, components) should use:
// this entry imports @nuxt/kit, which is Node-only.
export { alternateLinks, localeRedirectScript } from './links'
export type { AlternateLink, AlternateLinksOptions, LocaleRedirectScriptOptions } from './links'

const DETECTOR_WARNING =
  'locale-flow: @nuxtjs/i18n detectBrowserLanguage is on, so two detectors pick the language. In after-hydration mode set i18n.detectBrowserLanguage to false and let locale-flow decide.'

const nuxtModule: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: { name: 'locale-flow', configKey: 'localeFlow' },
  defaults: { mode: 'after-hydration', storage: 'cookie', key: 'locale-flow' },
  setup(options, nuxt) {
    const publicConfig = (nuxt.options.runtimeConfig.public ||= {})
    publicConfig.localeFlow = { ...(publicConfig.localeFlow as object | undefined), ...options }

    // @nuxtjs/i18n turns detectBrowserLanguage on by default, so undefined counts as on.
    const i18n = (nuxt.options as { i18n?: { detectBrowserLanguage?: unknown } }).i18n
    if (nuxt.options.dev && options.mode === 'after-hydration' && (i18n?.detectBrowserLanguage ?? true) !== false) {
      useLogger('locale-flow').warn(DETECTOR_WARNING)
    }

    const { resolve } = createResolver(import.meta.url)
    // Universal: on the server it only provides useLocale() from $i18n. Appended (and `dependsOn`
    // in the plugin) so it runs after @nuxtjs/i18n has defined $i18n.
    addPlugin({ src: resolve('./runtime/plugin') }, { append: true })
    addImports({ name: 'useLocale', from: 'locale-flow/vue' })
    // The runtime plugin imports #app, so Nuxt must transform it.
    const build = (nuxt.options.build ||= {} as typeof nuxt.options.build)
    build.transpile = [...(build.transpile ?? []), resolve('./runtime')]
    // Pre-bundled in dev, the auto-import and the runtime plugin could get two copies of the injection key.
    const vite = (nuxt.options.vite ||= {})
    const optimizeDeps = (vite.optimizeDeps ||= {})
    optimizeDeps.exclude = [...(optimizeDeps.exclude ?? []), 'locale-flow', 'locale-flow/vue']
  },
})

export default nuxtModule
