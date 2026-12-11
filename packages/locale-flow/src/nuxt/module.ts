import { addImports, addPlugin, createResolver, defineNuxtModule } from '@nuxt/kit'
import type { NuxtModule } from '@nuxt/schema'

export { alternateLinks, localeRedirectScript } from './links'
export type { AlternateLink, AlternateLinksOptions, LocaleRedirectScriptOptions } from './links'

/** Options under `localeFlow` in `nuxt.config`. Needs `@nuxtjs/i18n`; its `localeCodes` are the available locales. */
export interface ModuleOptions {
  /**
   * `after-hydration` (default): for `no_prefix` sites, prerendered or SSR in one locale; the
   * visitor's locale is applied with `$i18n.setLocale` once the app has mounted, so hydration
   * matches the HTML. `prefix`: for `prefix` / `prefix_except_default`; the URL decides the
   * locale and the module only saves the visitor's later changes (read them back with
   * `localeRedirectScript` on the root page).
   */
  mode: 'after-hydration' | 'prefix'
  /** Default `'cookie'`. */
  storage: 'cookie' | 'localStorage'
  /** Cookie name or localStorage key. Default `'locale-flow'`. */
  key: string
  /** Default `'en'`. */
  fallback?: string
  /** Saved value meaning "follow the system". Default `'system'`. */
  systemValue?: string
  aliases?: Record<string, string>
  cookie?: { maxAge?: number; path?: string; sameSite?: 'lax' | 'strict' | 'none' }
}

const nuxtModule: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: { name: 'locale-flow', configKey: 'localeFlow' },
  defaults: { mode: 'after-hydration', storage: 'cookie', key: 'locale-flow' },
  setup(options, nuxt) {
    const publicConfig = (nuxt.options.runtimeConfig.public ||= {})
    publicConfig.localeFlow = { ...(publicConfig.localeFlow as object | undefined), ...options }

    const { resolve } = createResolver(import.meta.url)
    addPlugin({ src: resolve('./runtime/plugin'), mode: 'client' })
    addImports({ name: 'useLocale', from: 'locale-flow/vue' })
    // Pre-bundled in dev, the auto-import and the runtime plugin could get two copies of the injection key.
    const vite = (nuxt.options.vite ||= {})
    const optimizeDeps = (vite.optimizeDeps ||= {})
    optimizeDeps.exclude = [...(optimizeDeps.exclude ?? []), 'locale-flow']
  },
})

export default nuxtModule
