import {
  computed, inject, readonly, shallowRef, watch,
  type App, type ComputedRef, type InjectionKey, type Plugin, type Ref,
} from 'vue'
import { createLocaleStore, type LocaleState, type LocaleStore, type LocaleStoreOptions } from '../core/store'
import { localeOptions } from '../core/options'
import { normalizeTag } from '../core/tags'

/** Structural type of a vue-i18n instance (legacy or composition); vue-i18n is never imported. */
export interface LocaleI18n {
  global: { locale: string | { value: string } }
}

interface LocalePluginExtras {
  /** vue-i18n instance, legacy or composition. Its locale follows the store and vice versa. */
  i18n?: LocaleI18n
}

/**
 * Either store options (the plugin creates the store), or `store` to reuse an existing one. With
 * `store`, its `available` list is used and the other store options are ignored; the store is
 * not destroyed on unmount.
 */
export type LocalePluginOptions = LocalePluginExtras &
  ((LocaleStoreOptions & { store?: undefined }) | ({ store: LocaleStore } & Partial<LocaleStoreOptions>))

export interface UseLocale {
  locale: Readonly<Ref<string>>
  preference: Readonly<Ref<string>>
  /** The value meaning "follow the system", for pickers (`'system'` unless the store sets another). */
  systemValue: string
  /** See `LocaleStore.setLocale`: resolves when the write has finished, never rejects. */
  setLocale(value: string): Promise<void>
  options: ComputedRef<{ code: string; name: string }[]>
}

interface Injected extends UseLocale {}

const key: InjectionKey<Injected> = Symbol('locale-flow')

function readLocale(i18n: LocaleI18n): string | undefined {
  const l = i18n.global.locale
  const value = typeof l === 'string' ? l : l?.value
  return typeof value === 'string' ? value : undefined
}

function writeLocale(i18n: LocaleI18n, value: string): void {
  const g = i18n.global as { locale: string | { value: string } }
  if (typeof g.locale === 'string') g.locale = value
  else g.locale.value = value
}

export function createLocalePlugin(options: LocalePluginOptions): Plugin & { store: LocaleStore } {
  const { i18n, store: given, ...storeOptions } = options
  const ownsStore = !given
  const store = given ?? createLocaleStore(storeOptions as LocaleStoreOptions)
  const available = store.available

  return {
    store,
    install(app: App) {
      const state = shallowRef<LocaleState>(store.getState())
      const unsubscribe = store.subscribe(() => {
        // Read fresh: a re-entrant setLocale can leave the argument stale.
        const current = store.getState()
        state.value = current
        if (i18n && readLocale(i18n) !== current.locale) writeLocale(i18n, current.locale)
      })

      let stopWatch: (() => void) | undefined
      if (i18n) {
        if (readLocale(i18n) !== state.value.locale) writeLocale(i18n, state.value.locale)
        stopWatch = watch(
          () => readLocale(i18n),
          (external) => {
            if (typeof external !== 'string') return
            const n = normalizeTag(external)
            if (!n) return
            const code = available.find((a) => normalizeTag(a) === n)
            if (code === undefined || code === store.getState().locale) return
            try {
              store.setLocale(code)
            } catch (err) {
              console.error('[locale-flow] could not follow the i18n locale:', err)
            }
          },
          { flush: 'sync' },
        )
      }

      const locale = computed(() => state.value.locale)
      const preference = computed(() => state.value.preference)
      const names = computed(() => localeOptions(available))
      provideLocale(app, {
        locale: readonly(locale),
        preference: readonly(preference),
        systemValue: store.systemValue,
        setLocale: (value) => store.setLocale(value),
        options: names,
      })

      const cleanup = () => {
        unsubscribe()
        stopWatch?.()
        if (ownsStore) store.destroy()
      }
      // Vue >= 3.5; older versions simply keep the subscription for the app's lifetime.
      ;(app as { onUnmount?: (fn: () => void) => void }).onUnmount?.(cleanup)
    },
  }
}

/**
 * Provide what `useLocale()` returns, driven by your own refs. For integrations (like the Nuxt
 * module) that cannot use `createLocalePlugin`; most apps never need it.
 */
export function provideLocale(app: App, value: UseLocale): void {
  app.provide(key, value)
}

export function useLocale(): UseLocale {
  const injected = inject(key, null)
  if (!injected) throw new Error('locale-flow: useLocale() needs createLocalePlugin() installed on the app')
  return injected
}
