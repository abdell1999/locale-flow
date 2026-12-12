import { defineNuxtPlugin, useRuntimeConfig } from '#app'
import type { LocaleFlowModuleOptions } from '../options'
import { setupLocaleFlow } from './setup'

export default defineNuxtPlugin({
  name: 'locale-flow',
  // @nuxtjs/i18n defines $i18n in its own (async) plugin.
  dependsOn: ['i18n:plugin'],
  setup(nuxtApp) {
    const handle = setupLocaleFlow(nuxtApp, (useRuntimeConfig().public.localeFlow ?? {}) as Partial<LocaleFlowModuleOptions>)
    // nuxtApp.$localeFlow: the same handle useLocale() returns.
    return handle ? { provide: { localeFlow: handle } } : {}
  },
})
