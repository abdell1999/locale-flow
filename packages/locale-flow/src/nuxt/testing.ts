// For tests of a Nuxt app: the runtime plugin's logic without `#app`, `@nuxt/kit` or a Nuxt build.
export { setupLocaleFlow } from './runtime/setup'
export type { LocaleFlowNuxtApp } from './runtime/setup'
/** The module options `setupLocaleFlow` reads; `ModuleOptions` from `locale-flow/nuxt` extends it. */
export type { LocaleFlowModuleOptions } from './options'
