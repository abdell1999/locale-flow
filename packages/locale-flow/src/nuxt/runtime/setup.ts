import type { App } from 'vue'
import { computed, readonly, ref, shallowRef, unref, watch } from 'vue'
// The bare specifier, as the useLocale auto-import uses: one module, one injection key.
import { provideLocale, type UseLocale } from 'locale-flow/vue'
import { createLocaleStore } from '../../core/store'
import { cookieStorage, localStorageStorage } from '../../core/storage'
import { localeOptions } from '../../core/options'
import { normalizeTag } from '../../core/tags'
import type { LocaleFlowModuleOptions } from '../options'

/** The part of the Nuxt app `setupLocaleFlow` uses; a real `NuxtApp` fits it. */
export interface LocaleFlowNuxtApp {
  vueApp: App
  /** @nuxtjs/i18n's `$i18n`. */
  $i18n?: unknown
  ssrContext?: unknown
  hook(name: 'app:mounted', fn: () => unknown): unknown
}

/** The part of @nuxtjs/i18n's `$i18n` this plugin uses. `localeCodes` and `locale` may be refs. */
interface NuxtI18n {
  localeCodes: unknown
  locale: unknown
  setLocale(code: string): unknown
}

function isI18n(value: unknown): value is NuxtI18n {
  return !!value && typeof (value as NuxtI18n).setLocale === 'function'
}

/**
 * What the locale-flow Nuxt plugin does, without `#app`: provides `useLocale()` on
 * `nuxtApp.vueApp` and, on the client, keeps the saved locale and @nuxtjs/i18n in step.
 * Returns the `useLocale()` handle (the plugin's `nuxtApp.$localeFlow`), or `undefined`
 * without `$i18n`. `env.server` overrides the detection (`import.meta.server`, else `ssrContext`).
 */
export function setupLocaleFlow(
  nuxtApp: LocaleFlowNuxtApp,
  options: Partial<LocaleFlowModuleOptions>,
  env: { server?: boolean } = {},
): UseLocale | undefined {
  const i18n = nuxtApp.$i18n
  if (!isI18n(i18n)) {
    console.warn('locale-flow: @nuxtjs/i18n not found; the locale-flow Nuxt module needs it')
    return undefined
  }
  const mode = options.mode === 'prefix' ? 'prefix' : 'after-hydration'
  const key = typeof options.key === 'string' && options.key ? options.key : 'locale-flow'
  const systemValue = typeof options.systemValue === 'string' ? options.systemValue : 'system'
  const codes = unref(i18n.localeCodes)
  const available = Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string') : []
  const names = computed(() => localeOptions(available))

  const currentI18n = (): string | undefined => {
    const value = unref(i18n.locale)
    return typeof value === 'string' ? value : undefined
  }

  // Nuxt replaces import.meta.server at build time; elsewhere (tests) ssrContext tells.
  const server =
    typeof env.server === 'boolean'
      ? env.server
      : typeof import.meta.server === 'boolean'
        ? import.meta.server
        : !!nuxtApp.ssrContext
  if (server) {
    // No storage or navigator here: useLocale() reports what @nuxtjs/i18n renders.
    const handle: UseLocale = {
      locale: readonly(computed(() => currentI18n() ?? available[0] ?? '')),
      preference: readonly(ref(systemValue)),
      systemValue,
      setLocale: () => Promise.resolve(),
      options: names,
    }
    provideLocale(nuxtApp.vueApp, handle)
    return handle
  }

  const store = createLocaleStore({
    available,
    storage: options.storage === 'localStorage' ? localStorageStorage(key) : cookieStorage(key, options.cookie),
    fallback: options.fallback,
    systemValue,
    aliases: options.aliases,
    // Nuxt (useHead / @nuxtjs/i18n) owns <html lang>.
    documentLang: false,
  })
  // createLocalePlugin is not used: with `i18n` it would write `global.locale` directly, bypassing
  // @nuxtjs/i18n's setLocale (lazy messages, its own cookie), and its `locale` would be the
  // detected one during hydration. These refs mirror $i18n until the store takes over.
  const state = shallowRef(store.getState())
  store.subscribe(() => {
    state.value = store.getState()
  })
  /** True once (after-hydration only) the store's locale has been applied to $i18n. */
  const following = ref(false)
  /** True after app:mounted. Until then `preference` matches the server (systemValue), so hydration matches. */
  const hydrated = ref(false)
  nuxtApp.hook('app:mounted', () => {
    hydrated.value = true
  })
  const handle: UseLocale = {
    locale: readonly(computed(() => (following.value ? state.value.locale : (currentI18n() ?? state.value.locale)))),
    preference: readonly(computed(() => (hydrated.value ? state.value.preference : systemValue))),
    systemValue,
    setLocale: (value) => store.setLocale(value),
    options: names,
  }
  provideLocale(nuxtApp.vueApp, handle)

  const toAvailable = (code: string | undefined): string | undefined => {
    const n = typeof code === 'string' ? normalizeTag(code) : ''
    return n ? available.find((a) => normalizeTag(a) === n) : undefined
  }
  /** Applies `target` to $i18n; false if $i18n.setLocale failed. */
  const pushToI18n = async (target: string): Promise<boolean> => {
    if (currentI18n() === target) return true
    try {
      await i18n.setLocale(target)
      return true
    } catch (err) {
      console.error('[locale-flow] $i18n.setLocale failed:', err)
      return false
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
    return handle
  }

  // After a failed $i18n.setLocale the store and $i18n disagree; compare with the saved
  // preference then, or choosing the store's locale in a switcher would not be saved.
  let diverged = false
  const sync = async () => {
    const ok = await pushToI18n(store.getState().locale)
    diverged = !ok
    following.value = ok
  }
  nuxtApp.hook('app:mounted', async () => {
    await store.ready
    store.subscribe(() => {
      void sync()
    })
    persistI18nChanges(() => (diverged ? store.getState().preference : store.getState().locale))
    await sync()
  })
  return handle
}
