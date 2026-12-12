# Changelog

## 0.1.1 — 2026-12-12

- Nuxt: `locale-flow/nuxt/testing` exports `setupLocaleFlow` to test Nuxt apps without a Nuxt build.
- Nuxt: `nuxtApp.$localeFlow` gives the `useLocale()` handle outside components, for example in Pinia. It is read-only on the server.
- Nuxt: in dev, a warning when `@nuxtjs/i18n` `detectBrowserLanguage` is on in `after-hydration` mode.
- Extensions: `api` option (for example WXT's `browser`) on `createExtensionLocale`, `extensionStorage`, `extensionPreferences`, `loadMessages`, `loadMessagesBatch` and `registerLocaleRelay`.
- Extensions: `onError` is called when the messages of a locale fail to load, and the relay reply carries the error text.
- Extensions: new export `loadMessagesBatch(locales, context, options)` loads the messages of several locales at once.
- Extensions: one relay request for several locales, a background cache per folder, and a fallback to the 0.1.0 message so old and new versions can mix.
- Extensions: `rememberLocale` (on by default) keeps the last locale in `localStorage` as the first guess for `<html lang dir>` on extension pages.
- Extensions: `formatMessage` handles `$` runs and a lone `$` like `chrome.i18n`.
- Core: `fieldStorage(storage, field, { defaults })` for a settings object that does not exist yet.
- Core: with an async storage, the echo of the store's own pending writes is ignored, so the last `setLocale` wins.
- Check: CLDR plural forms may leave out the count when another form of the same locale has it.
- Check: `checkLocales` reports fewer `placeholder-mismatch` errors for CLDR plural keys; a test that expected that error (for example ar `pathCount.one`) needs updating.

## 0.1.0 — 2026-12-11

- First release: `pickLocale`, `createLocaleStore` and storages, the translation file checker, and adapters for Vue, Nuxt, React, Angular and browser extensions.
