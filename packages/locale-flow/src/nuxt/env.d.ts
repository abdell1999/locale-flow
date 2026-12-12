// Just what the runtime plugin uses from Nuxt; the app's own generated types take over there.
declare module '#app' {
  export type LocaleFlowNuxtApp = import('./runtime/setup').LocaleFlowNuxtApp
  /** Augmented by module.ts with `$localeFlow`, as in a real Nuxt app. */
  export interface NuxtApp {}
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
