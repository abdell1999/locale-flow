// Just what the runtime plugin uses from Nuxt; the app's own generated types take over there.
declare module '#app' {
  import type { App } from 'vue'
  export interface LocaleFlowNuxtApp {
    vueApp: App
    $i18n?: unknown
    ssrContext?: unknown
    hook(name: 'app:mounted', fn: () => unknown): unknown
  }
  export interface LocaleFlowNuxtPlugin<T> {
    name?: string
    dependsOn?: string[]
    setup: (nuxtApp: LocaleFlowNuxtApp) => T
  }
  export function defineNuxtPlugin<T>(plugin: LocaleFlowNuxtPlugin<T>): LocaleFlowNuxtPlugin<T>
  export function useRuntimeConfig(): { public: { localeFlow?: Record<string, unknown> } }
}

interface ImportMeta {
  /** Replaced by Nuxt at build time; absent elsewhere. */
  readonly server?: boolean
}
