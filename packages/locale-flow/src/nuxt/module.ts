import { addImports, addPlugin, createResolver, defineNuxtModule } from '@nuxt/kit'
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
}

// Also importable from `locale-flow/nuxt/links`, which is what app code (pages, components) should use:
// this entry imports @nuxt/kit, which is Node-only.
export { alternateLinks, localeRedirectScript } from './links'
export type { AlternateLink, AlternateLinksOptions, LocaleRedirectScriptOptions } from './links'

const nuxtModule: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: { name: 'locale-flow', configKey: 'localeFlow' },
  defaults: { mode: 'after-hydration', storage: 'cookie', key: 'locale-flow' },
  setup(options, nuxt) {
    const publicConfig = (nuxt.options.runtimeConfig.public ||= {})
    publicConfig.localeFlow = { ...(publicConfig.localeFlow as object | undefined), ...options }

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
