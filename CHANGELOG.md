# Changelog

## 0.2.0 — 2026-12-30

- `cookieStorage` and `localStorageStorage` take `clearValue`, like `extensionStorage`: saving that value deletes the cookie or key. With your `systemValue` as `clearValue`, a server that reads the cookie never receives `system`.
- README: starting vue-i18n from a server-rendered page, inline scripts under a content security policy, and `expectLocales` in projects whose tests run in jsdom.

## 0.1.4 — 2026-12-23

- Nuxt: apps with `ssr: false` for the whole site are recognised as not server-rendered. Nuxt does not give them `payload.serverRendered` on the client, so 0.1.3 treated them as server-rendered pages: the locale was applied after mounting and `<html lang dir>` was never written.

## 0.1.3 — 2026-12-12

- Nuxt: in `after-hydration` mode, pages Nuxt did not render on the server (`ssr: false`, a route rule `ssr: false`, the SPA fallback; `payload.serverRendered` is `false`) get the saved or browser locale at `app:created`, before the app mounts. Nuxt waits for `$i18n.setLocale`, up to 3 seconds, so the messages are loaded and the first paint is in that locale, without a flash of the default one; after 3 seconds the app mounts and switches when the messages arrive. On routes that are not pinned, `<html lang>` is written when it is missing or still the module's own value, so a `lang` the app writes wins; `dir`, while missing or the module's, follows `lang`. `useLocale().preference` shows the saved choice from the first render. Server-rendered and prerendered pages are unchanged.
- Nuxt: `definePageMeta({ localeFlow: { pinned: true } })` marks a page that sets its own locale. In `after-hydration` mode the module does not switch the locale there and does not save the page's locale as the user's choice. `useLocale().setLocale` still saves, without switching or navigating, and leaving the page applies the saved choice. `prefix` mode ignores the flag. Set the locale in the page, not in middleware or a guard.
- Nuxt: `setupLocaleFlow` from `locale-flow/nuxt/testing` reads the optional `payload` and `$router` of the fake app, and may call `hook('app:created', fn)`.

## 0.1.2 — 2026-12-12

- `setLocale` returns a promise that resolves when the choice is saved, and never rejects. It does the same in the Vue, Nuxt, React and Angular adapters. If you wrote your own `UseLocale` or `LocaleService` whose `setLocale` returns `void`, TypeScript now asks for a `Promise<void>`. If your lint uses `no-floating-promises`, calls that do not `await` it may be reported. A concise arrow that returns `setLocale`'s result, for example React `useEffect(() => setLocale('es'), [])`, now returns a Promise; wrap the call in braces: `useEffect(() => { setLocale('es') }, [])`.
- Extensions: `createExtensionLocale` returns `setLocale(value)`. It resolves once the choice is saved and the messages of the new locale have loaded or failed. A call overtaken by a newer one still resolves, after its own messages load.
- Extensions: `extensionStorage(key, area, api, { clearValue })`. Saving `clearValue` removes the key instead of writing it, for apps that store "automatic" as no saved value.
- Core: with an async storage, `<html lang dir>` is left as it is until the saved choice has been read, so the page no longer shows the browser's language first. The remembered last locale on extension pages still applies early.
- Check: `ignoreLocales` (CLI `--ignore-locale`, can be repeated) skips locales, given as a tag (`zh-CN`) or a Chrome folder (`zh_CN`). The base and `defaultLocale` are never skipped.
- Check: `bracePlaceholders` (CLI `--brace-placeholders`) compares `{name}` tokens in Chrome `messages.json` files with the base. It does not apply the plural-form allowance.
- Docs: `fieldStorage` can lose a write when another part of the app writes the same object at the same moment.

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
