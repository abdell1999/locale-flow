// Apart from module.ts, and under another name, so the bundled d.ts of locale-flow/nuxt/testing does not
// resolve it through module.d.ts (which imports @nuxt/schema and augments #app). module.ts extends it as ModuleOptions.
/** Options under `localeFlow` in `nuxt.config`. Needs `@nuxtjs/i18n`; its `localeCodes` are the available locales. */
export interface LocaleFlowModuleOptions {
  /**
   * `after-hydration` (default): for `no_prefix` sites, prerendered or SSR in one locale; the
   * visitor's locale is applied with `$i18n.setLocale` once the app has mounted, so hydration
   * matches the HTML. Pages Nuxt did not server-render (`ssr: false`) get it before mount instead,
   * and routes with `definePageMeta({ localeFlow: { pinned: true } })` are left to the page. `prefix`: for `prefix` / `prefix_except_default`; the URL decides the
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
