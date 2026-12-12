import type { App } from 'vue'
import { computed, readonly, ref, shallowRef, unref, watch } from 'vue'
// The bare specifier, as the useLocale auto-import uses: one module, one injection key.
import { provideLocale, type UseLocale } from 'locale-flow/vue'
import { createLocaleStore } from '../../core/store'
import { cookieStorage, localStorageStorage } from '../../core/storage'
import { localeOptions } from '../../core/options'
import { normalizeTag } from '../../core/tags'
import { applyDocumentLang } from '../../core/document'
import type { LocaleFlowModuleOptions } from '../options'

/** The part of the Nuxt app `setupLocaleFlow` uses; a real `NuxtApp` fits it. */
export interface LocaleFlowNuxtApp {
  vueApp: App
  /** @nuxtjs/i18n's `$i18n`. */
  $i18n?: unknown
  ssrContext?: unknown
  /**
   * Nuxt's payload. `serverRendered: false` (Nuxt's SPA renderer: `ssr: false`, a route rule
   * `ssr: false`, the SPA fallback page) means nothing is hydrated, so after-hydration mode
   * applies the locale before the app mounts.
   */
  payload?: { serverRendered?: boolean }
  /** vue-router (`nuxtApp.$router`), read for `route.meta.localeFlow.pinned`. Optional. */
  $router?: unknown
  hook(name: 'app:created' | 'app:mounted', fn: () => unknown): unknown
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

/** True when the route's meta has `localeFlow: { pinned: true }` (set with `definePageMeta`). */
function isPinnedRoute(router: unknown): boolean {
  const route = unref((router as { currentRoute?: unknown } | null | undefined)?.currentRoute) as { meta?: unknown } | undefined
  const flag = (route?.meta as { localeFlow?: unknown } | null | undefined)?.localeFlow
  return !!flag && typeof flag === 'object' && (flag as { pinned?: unknown }).pinned === true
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
  /** No server HTML to match (after-hydration only): apply the locale before mount, at app:created. */
  const spa = mode === 'after-hydration' && nuxtApp.payload?.serverRendered === false
  /** On a pinned route the page owns the locale: not applied, not saved (after-hydration only). */
  const pinned = () => mode === 'after-hydration' && isPinnedRoute(nuxtApp.$router)
  /** True once (after-hydration only) the store's locale has been applied to $i18n. */
  const following = ref(false)
  /**
   * True after app:mounted. Until then `preference` matches the server (systemValue), so hydration
   * matches. Without server HTML there is nothing to match, so it starts true.
   */
  const hydrated = ref(spa)
  nuxtApp.hook('app:mounted', () => {
    hydrated.value = true
  })
  const handle: UseLocale = {
    locale: readonly(
      computed(() => (following.value && !pinned() ? state.value.locale : (currentI18n() ?? state.value.locale))),
    ),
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
  const persistI18nChanges = (differsFrom: () => string, skip: () => boolean = () => false) =>
    watch(
      currentI18n,
      (code) => {
        if (skip()) return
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
  /** The `<html lang>` this plugin last wrote (SPA only); once something else rewrites it, the app owns it. */
  let ownLang: string | null | undefined
  const writeLang = (code: string, boot: boolean) => {
    if (!spa || typeof document === 'undefined') return
    const el = document.documentElement
    if (!el) return
    if (!boot && (ownLang === undefined || el.getAttribute('lang') !== ownLang)) {
      ownLang = undefined
      return
    }
    applyDocumentLang(code)
    ownLang = el.getAttribute('lang')
  }
  const sync = async (boot = false) => {
    // A pinned page sets its own locale; a choice made there is saved and applied on leaving.
    if (pinned()) return
    const target = store.getState().locale
    const ok = await pushToI18n(target)
    diverged = !ok
    following.value = ok
    if (ok && !pinned()) writeLang(target, boot)
  }
  const start = async (boot: boolean) => {
    await store.ready
    store.subscribe(() => {
      void sync()
    })
    persistI18nChanges(() => (diverged ? store.getState().preference : store.getState().locale), pinned)
    // Leaving a pinned route: apply the saved choice or the browser language, as on any route.
    watch(pinned, (isPinned) => {
      if (!isPinned) void sync()
    })
    await sync(boot)
  }
  // Nuxt awaits app:created before mounting, and its router has resolved the first route by then.
  if (spa) nuxtApp.hook('app:created', () => start(true))
  else nuxtApp.hook('app:mounted', () => start(false))
  return handle
}
