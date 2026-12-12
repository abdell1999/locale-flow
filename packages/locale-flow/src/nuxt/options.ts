// Apart from module.ts so that locale-flow/nuxt/testing does not pull in @nuxt/schema or the #app augmentation.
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
