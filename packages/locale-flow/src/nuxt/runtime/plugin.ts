import { defineNuxtPlugin, useRuntimeConfig } from '#app'
import { unref, watch } from 'vue'
// The bare specifier, as the useLocale auto-import uses: one module, one injection key.
import { createLocalePlugin } from 'locale-flow/vue'
import { createLocaleStore } from '../../core/store'
import { cookieStorage, localStorageStorage } from '../../core/storage'
import { normalizeTag } from '../../core/tags'
import type { ModuleOptions } from '../module'

/** The part of @nuxtjs/i18n's `$i18n` this plugin uses. `localeCodes` and `locale` may be refs. */
interface NuxtI18n {
  localeCodes: unknown
  locale: unknown
  setLocale(code: string): unknown
}

function isI18n(value: unknown): value is NuxtI18n {
  return !!value && typeof (value as NuxtI18n).setLocale === 'function'
}

export default defineNuxtPlugin((nuxtApp) => {
  const i18n = nuxtApp.$i18n
  if (!isI18n(i18n)) {
    console.warn('locale-flow: @nuxtjs/i18n not found; the locale-flow Nuxt module needs it')
    return
  }
  const options = (useRuntimeConfig().public.localeFlow ?? {}) as Partial<ModuleOptions>
  const mode = options.mode === 'prefix' ? 'prefix' : 'after-hydration'
  const key = typeof options.key === 'string' && options.key ? options.key : 'locale-flow'
  const codes = unref(i18n.localeCodes)
  const available = Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string') : []

  const store = createLocaleStore({
    available,
    storage: options.storage === 'localStorage' ? localStorageStorage(key) : cookieStorage(key, options.cookie),
    fallback: options.fallback,
    systemValue: options.systemValue,
    aliases: options.aliases,
    // Nuxt (useHead / @nuxtjs/i18n) owns <html lang>.
    documentLang: false,
  })
  // No `i18n` here on purpose: the Vue adapter would write `global.locale` directly, bypassing
  // @nuxtjs/i18n's setLocale (lazy messages, its own cookie) and breaking hydration.
  nuxtApp.vueApp.use(createLocalePlugin({ available, store }))

  const currentI18n = (): string | undefined => {
    const value = unref(i18n.locale)
    return typeof value === 'string' ? value : undefined
  }
  const toAvailable = (code: string | undefined): string | undefined => {
    const n = typeof code === 'string' ? normalizeTag(code) : ''
    return n ? available.find((a) => normalizeTag(a) === n) : undefined
  }
  const pushToI18n = async (locale: string) => {
    if (currentI18n() === locale) return
    try {
      await i18n.setLocale(locale)
    } catch (err) {
      console.error('[locale-flow] $i18n.setLocale failed:', err)
    }
  }
  /** Save $i18n.locale changes made elsewhere (language switcher, prefixed route). */
  const persistI18nChanges = (differsFrom: () => string) =>
    watch(
      currentI18n,
      (code) => {
        const match = toAvailable(code)
        if (match === undefined || match === differsFrom()) return
        try {
          store.setLocale(match)
        } catch {
          // never throw from a watcher
        }
      },
      { flush: 'sync' },
    )

  if (mode === 'prefix') {
    // The URL decides the locale; compare with the saved preference so that visiting the
    // locale the browser would pick anyway is still remembered.
    persistI18nChanges(() => store.getState().preference)
    return
  }

  nuxtApp.hook('app:mounted', async () => {
    await store.ready
    store.subscribe(() => {
      void pushToI18n(store.getState().locale)
    })
    persistI18nChanges(() => store.getState().locale)
    await pushToI18n(store.getState().locale)
  })
})
