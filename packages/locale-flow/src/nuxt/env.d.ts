// Just what the runtime plugin uses from Nuxt; the app's own generated types take over there.
declare module '#app' {
  import type { App } from 'vue'
  export interface LocaleFlowNuxtApp {
    vueApp: App
    $i18n?: unknown
    hook(name: 'app:mounted', fn: () => unknown): unknown
  }
  export function defineNuxtPlugin<T>(plugin: (nuxtApp: LocaleFlowNuxtApp) => T): (nuxtApp: LocaleFlowNuxtApp) => T
  export function useRuntimeConfig(): { public: { localeFlow?: Record<string, unknown> } }
}
