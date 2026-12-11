export { normalizeTag, parseTag, scriptOf } from './core/tags'
export { pickLocale, pickLocaleScript } from './core/pick'
export type { PickLocaleOptions } from './core/pick'
export { browserPreferences, extensionPreferences, parseAcceptLanguage } from './core/preferences'
export {
  memoryStorage, localStorageStorage, cookieStorage, extensionStorage, fieldStorage,
} from './core/storage'
export type { LocaleStorage } from './core/storage'
