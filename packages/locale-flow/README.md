# locale-flow

Choose, remember and apply the user's language. A small framework-free core, adapters for Vue, Nuxt, React, Angular and browser extensions, and a checker for translation files.

It is not a translation engine. It picks the language, saves the choice, sets `<html lang dir>` and tells your i18n library to switch. The translating stays with vue-i18n, i18next, ngx-translate or `chrome.i18n`. The checker reads your translation files and reports problems; it never changes them.

Zero runtime dependencies. ESM only, with types. Node 20 or later for the checker and the CLI.

## Install

```sh
npm install locale-flow
```

Frameworks are optional peer dependencies: `vue ^3.4`, `nuxt ^3 || ^4` (with `@nuxt/kit`, which Nuxt installs), `react >=18`, `@angular/core >=17` with `rxjs >=7`. Install only the one you use.

| Import | What it is |
| --- | --- |
| `locale-flow` | Core: `pickLocale`, `createLocaleStore`, storages, `localeOptions` |
| `locale-flow/check` | Translation file checker and the `expectLocales` test helper |
| `locale-flow/vue` | `createLocalePlugin`, `useLocale` |
| `locale-flow/nuxt` | Nuxt module, for `nuxt.config` |
| `locale-flow/nuxt/links` | `localeRedirectScript`, `alternateLinks`, for pages and components |
| `locale-flow/nuxt/testing` | `setupLocaleFlow`, for tests of a Nuxt app |
| `locale-flow/react` | `LocaleProvider`, `useLocale` |
| `locale-flow/angular` | `provideLocaleFlow`, `injectLocale` |
| `locale-flow/chrome` | `createExtensionLocale`, `registerLocaleRelay`, `loadMessages`, `loadMessagesBatch`, `formatMessage` |

The `locale-flow` binary runs the checker from the command line.

## How the language is picked

`pickLocale` returns one entry of your `available` list, written exactly as you wrote it there. The order is:

1. The saved choice, if it is one of `available`. The system value (`'system'` by default) is ignored here.
2. Then each browser preference in order, and for each one:
   1. an alias you defined for it;
   2. an exact match, ignoring case and `_` versus `-`;
   3. the same language: the bare code if you ship it (`de`), otherwise the first regional variant you ship (`de-CH`).
3. If nothing matched, the `fallback` (`'en'` by default) if it is available, otherwise the first entry of `available`.

Chinese is matched by script. `zh-TW`, `zh-HK` and `zh-MO` are Traditional (`Hant`); any other `zh` is Simplified (`Hans`); an explicit script such as `zh-Hant` must match as well. A Traditional preference never lands on a Simplified locale.

```ts
import { pickLocale } from 'locale-flow'

// de-AT is not shipped, but its language is: it lands on `de`.
pickLocale({ preferences: ['de-AT', 'en-US'], available: ['de', 'en'] }) // 'de'

// zh-TW is Traditional, zh-CN is Simplified: no match, so the fallback.
pickLocale({ preferences: ['zh-TW'], available: ['en', 'zh-CN'] }) // 'en'
```

Garbage in `preferences` (`''`, `'*'`, `'en-'`, `null`) is skipped and never throws. `aliases` maps a preference to one of your locales, for example `{ no: 'nb' }`.

To run the same rules in an inline script before the app loads, `pickLocaleScript(options)` returns the source of a `(saved, preferences) => locale` function.

A strict content security policy (`script-src 'self'`) blocks inline scripts. Give the script the nonce your server creates for each response, or write the generated code to a `.js` file at build time and load it with a plain `<script src>`. If your server can read the cookie and `Accept-Language`, it can pick the language itself and you need no script.

## The store

```ts
import { createLocaleStore, localStorageStorage } from 'locale-flow'

const store = createLocaleStore({
  available: ['en', 'es', 'ar'],
  storage: localStorageStorage('my-app:locale'),
  onChange: (state) => console.log(state.locale),
})

store.getState()      // first visit, Spanish browser: { locale: 'es', preference: 'system' }
                      // returning user who chose Arabic: { locale: 'ar', preference: 'ar' }
store.setLocale('ar') // updates the state now and saves the choice
await store.setLocale(store.systemValue) // back to following the browser, once saved
await store.ready     // the saved value has been read; never rejects
```

- `getState()` returns `{ locale, preference }`. `locale` is the entry of `available` in use. `preference` is the saved entry, or the system value.
- A storage that answers synchronously (`localStorageStorage`, `cookieStorage`, `memoryStorage`, or your own `get()` that returns a plain value) is read while the store is created, so the first `getState()` already has the saved choice and nothing flips after the first paint. An async storage (`extensionStorage`, `fieldStorage`, a `get()` that returns a promise) is applied when `ready` resolves; until then the state comes from the browser languages.
- `subscribe(listener)` returns an unsubscribe function. `onChange` receives the same states. If a listener calls `setLocale`, the newer state reaches every listener and the older one is not delivered again, so everyone ends on the latest state.
- `setLocale(value)` accepts an entry of `available` or the system value; anything else throws a `RangeError` right away, before any promise exists. The state changes at once; the returned promise resolves when the storage write has finished, and never rejects (a failed write still resolves), so you can `await` it before closing a popup or reloading. The `setLocale` of the Vue, Nuxt, React and Angular adapters returns the same promise. If it runs before `ready` resolves, the user's choice wins over the late storage read. With an async storage, the store ignores the echo of its own writes that are still in flight, so the last `setLocale` wins even when the storage reports the older value late.
- `available` is a frozen copy of the list you passed; changing your array later has no effect. `systemValue` is the value meaning "follow the browser" (`'system'` unless you set another), handy for the "Automatic" entry of a picker. `localeOptions(available)` gives `{ code, name }[]` for a language picker, each language named in its own language (`names` overrides a name).
- `documentLang` (on by default) sets `<html lang>` and `dir` (`rtl` for `ar`, `he`, `fa`, `ur`). Pass `false` to leave the document alone. With an async storage the document is left as it is until the saved choice has been read (or the read fails), so it never shows the browser's language first.
- `destroy()` stops watching the storage.

If the storage throws or rejects (Safari private mode, cookies disabled), the store still picks a locale, `ready` still resolves and `setLocale` still updates the state.

### Storages

| Storage | Notes |
| --- | --- |
| `localStorageStorage(key, { clearValue }?)` | Follows changes from other tabs |
| `cookieStorage(name, { maxAge, path, sameSite, clearValue }?)` | One year, `Path=/`, `SameSite=Lax` by default |
| `memoryStorage(initial?)` | Default when you pass none; handy in tests |
| `extensionStorage(key, 'local' \| 'sync', api?, { clearValue }?)` | `chrome.storage` or `browser.storage`; follows changes |
| `fieldStorage(storage, field, { defaults })` | One string field of an object storage |
| your own | Any `{ get, set, watch? }`, sync or async |

With `clearValue`, saving that value removes the key or cookie, and any other language is written as usual. Pass your `systemValue` to store "automatic" as an absent value, which the store reads as automatic again.

It helps when a server reads the cookie: without it, choosing automatic sends `locale=system`, which the server has to discard before looking at `Accept-Language`.

```ts
cookieStorage('locale', { clearValue: 'system' })
```

In an extension that already stores automatic as an absent key:

```ts
createLocaleStore({
  available: ['en', 'es'],
  systemValue: 'browser',
  storage: extensionStorage('locale', 'local', undefined, { clearValue: 'browser' }),
})
```

### Keeping an existing key and `'auto'`

If your app already saves its language under its own key, with its own word for "follow the browser", keep both. `systemValue` is the word, `fieldStorage` reads one field of an existing settings object and keeps the other fields when it writes.

```ts
import { createLocaleStore, fieldStorage, localStorageStorage } from 'locale-flow'

// Existing data: localStorage['settings'] = '{"theme":"dark","lang":"auto"}'
const settings = localStorageStorage('settings')
const json = {
  get: async () => JSON.parse((await settings.get()) ?? '{}') as Record<string, unknown>,
  set: async (value: Record<string, unknown>) => settings.set(JSON.stringify(value)),
}

const store = createLocaleStore({
  available: ['en', 'es'],
  systemValue: 'auto',
  storage: fieldStorage(json, 'lang'),
})
```

If the settings object may not exist yet, pass `defaults`. The first save then writes a copy of them together with the field. An object that already exists is never filled in with defaults, and reading and watching are not affected.

```ts
fieldStorage(json, 'lang', { defaults: { theme: 'dark' } })
```

`fieldStorage` reads the object, changes the field and writes the whole object back. If another part of your app writes the same object at the same moment, one of the two writes can be lost. When that can happen, write your own storage on top of the code that already saves your settings.

## Checking translation files

Three layouts are supported. The format is detected from the folder, or set with `format`.

| Format | Layout |
| --- | --- |
| `json` | `dir/en.json`, `dir/es.json` |
| `namespaced` | `dir/en/common.json`, `dir/es/common.json` |
| `chrome` | `_locales/en/messages.json`, `_locales/es/messages.json` |

The rules:

- Errors: `missing-key`, `extra-key` (unless `allowExtraKeys`), `empty`, `placeholder-mismatch` (`{name}`, or `$1` and `$NAME$` in Chrome files), `unreadable-file` (invalid JSON), `missing-base`, `missing-default-locale` (Chrome).
- Placeholders are compared as sets: named `{name}` and list `{0}` in JSON files; `$1` to `$9` and `$NAME$` in Chrome files (`$1$UNIT$` is `$1` followed by `$UNIT$`).
- Options that add errors: `plurals` (the number of `|` forms must match the base, except single-form languages) gives `plural-count`; `vueSyntax` reports an unescaped `{`, `}`, `@` or `|` for vue-i18n. Linked messages (`@:key`, `@.lower:key`, `@:(key)`) are valid and not reported. `|` is only reported when `plurals` is off.
- Plural forms written as separate keys (`items.one`, `items.other`, and so on) may leave out a placeholder, usually the count in `one`, when another form of the same message in that locale still has it, the base has such sibling forms too, and the translation adds no placeholder the base lacks. Otherwise the placeholder mismatch is an error.
- Single-form languages default to `zh`, `ja`, `ko`, `vi`, `th`, `id` and `ms`. Pass `plurals: { singleForm: ['zh', 'ja'] }` to use your own list.
- `ignoreLocales: ['zh_CN', 'zh-TW']` skips those locales completely (no problems, not even unreadable files). Each entry must name the exact locale or folder: it is a tag or a Chrome folder name (`zh-CN` and `zh_CN` match the same folder, case does not matter), and `'zh'` does not skip `zh_CN` or `zh-TW`. An entry that names `base` or `defaultLocale` is ignored, so the base is never skipped.
- `bracePlaceholders: true` (Chrome format only) also compares the `{name}` tokens in each message with the base and reports `placeholder-mismatch`, for extensions that interpolate `{x}` themselves. Order does not matter. It does not apply the plural-form allowance, so a token the base has must be in every message. It has no effect on `json` and `namespaced`, which always compare `{name}`.
- Warnings: `untranslated` (same text as the base, `ignore` skips listed texts), `unknown-chrome-locale`.

### In a test

`expectLocales` works in any test runner. It prints warnings and throws one error listing every error problem.

```ts
import { it } from 'vitest'
import { expectLocales } from 'locale-flow/check'

it('translations are consistent', async () => {
  await expectLocales({ dir: 'src/locales', base: 'en', plurals: true, vueSyntax: true })
})
```

If your Vitest tests run in jsdom and you build `dir` with `fileURLToPath(new URL('.', import.meta.url))`, it fails with `The URL must be of scheme file`: there Vite turns that expression into an `http://localhost` URL. Run that file in Node by putting `// @vitest-environment node` on its first line.

`checkLocales` takes the same options and returns `{ problems, errors, warnings }` if you want to handle the result yourself.

### On the command line

```sh
npx locale-flow check src/locales --base en --plurals --vue-syntax
```

Options: `--format json|namespaced|chrome`, `--allow-extra`, `--plurals`, `--vue-syntax`, `--untranslated`, `--default-locale <code>`, `--ignore-locale <code>` (repeat it for several locales), `--brace-placeholders`.

Exit codes: `0` no errors (warnings are fine), `1` at least one error or an unreadable directory, `2` wrong usage.

## Vue

```ts
import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import { cookieStorage } from 'locale-flow'
import { createLocalePlugin } from 'locale-flow/vue'

const i18n = createI18n({ legacy: false, locale: 'en', messages })

createApp(App)
  .use(i18n)
  .use(createLocalePlugin({ available: ['en', 'es'], storage: cookieStorage('locale'), i18n }))
  .mount('#app')
```

`i18n` can be a legacy or a composition instance. Its `locale` follows the store, and changing `i18n.global.locale` yourself updates the store (values that are not in `available` are ignored). Without `i18n` the plugin only provides the state.

To share a store you already created, pass `createLocalePlugin({ store, i18n })`. Its `available` list is used, the other store options are not needed, and the plugin does not destroy it on unmount.

```vue
<script setup lang="ts">
import { useLocale } from 'locale-flow/vue'
const { locale, preference, systemValue, setLocale, options } = useLocale()
</script>

<template>
  <select :value="preference" @change="setLocale(($event.target as HTMLSelectElement).value)">
    <option :value="systemValue">Automatic</option>
    <option v-for="o in options" :key="o.code" :value="o.code">{{ o.name }}</option>
  </select>
</template>
```

`locale` and `preference` are read-only refs.

### Pages rendered by a server

In an app whose server already picked the language and wrote it in `<html lang>` (Laravel with Inertia, Rails), start vue-i18n with that language:

```ts
import { cookieStorage, pickLocale } from 'locale-flow'

const available = ['en', 'es']
const locale = pickLocale({ saved: document.documentElement.lang, preferences: [], available, fallback: 'en' })
const i18n = createI18n({ legacy: false, locale, messages })

app.use(i18n).use(createLocalePlugin({
  available,
  storage: cookieStorage('locale', { clearValue: 'system' }),
  i18n,
}))
```

Read `<html lang>` before creating the plugin, which writes it. The plugin then uses the saved language or, without one, the browser's, so the page keeps its language as long as the server reads the same cookie and then `Accept-Language`. The cookie is written by JavaScript: exclude it from your framework's cookie encryption, if it has one.

## Nuxt

The module sits on top of `@nuxtjs/i18n`, whose `localeCodes` are the available locales.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxtjs/i18n', 'locale-flow/nuxt'],
  localeFlow: { mode: 'after-hydration', storage: 'cookie', key: 'locale-flow' },
})
```

It adds an auto-imported `useLocale()` with the same shape as the Vue one. Other options: `fallback`, `systemValue`, `aliases`, `cookie`.

The same handle is on the Nuxt app as `$localeFlow`, for code that has no composable context, such as a Pinia store:

```ts
const { $localeFlow } = useNuxtApp()
$localeFlow.setLocale('es')
```

Inside your own `defineNuxtPlugin` setup, read it through `useNuxtApp().$localeFlow`, because the setup parameter types it as `unknown`.

On the server `$localeFlow` is read-only: `locale` follows what `@nuxtjs/i18n` renders, `preference` is the system value and `setLocale` does nothing (its promise resolves at once).

In `after-hydration` mode, `@nuxtjs/i18n` has `detectBrowserLanguage` on unless you turn it off, and then two detectors pick the language. In dev the module logs a warning when it is on. Set `i18n: { detectBrowserLanguage: false }` and let locale-flow decide.

Until the app has mounted, `useLocale().preference` is the system value on both the server and the client, so a settings control rendered from it hydrates without a mismatch. After mounting it shows the saved choice. In an app without server rendering (see below) there is nothing to hydrate, so it shows the saved choice from the first render.

**`after-hydration`** (default) is for `no_prefix` sites that are prerendered or rendered in one language. The HTML is built in that language. Once the app has mounted, the module reads the saved choice or the browser languages and calls `$i18n.setLocale`, so hydration still matches the HTML.

*Without server rendering.* When Nuxt did not render the page on the server (`ssr: false`, a route rule with `ssr: false`, or the SPA fallback page), there is no hydration to protect. Nuxt marks these pages with `payload.serverRendered: false` (or, when the whole app has `ssr: false`, only with `data-ssr="false"` in the page's `__NUXT_DATA__` script), and in `after-hydration` mode the module then applies the saved choice or the browser language at `app:created`. Nuxt waits for that hook before it mounts the app, and `$i18n.setLocale` has loaded the messages by then, so the first paint is already in the user's language, with no flash of the default one. If the messages take more than 3 seconds, the app mounts in the locale `$i18n` already has and switches when they arrive, so a hung request does not leave a blank page. Server-rendered and prerendered pages behave as before.

In this case the module also sets `<html lang dir>`. On routes that are not pinned it writes `lang` for the locale on screen whenever the attribute is missing or still holds the module's own value, so after a page's head removes it (a pinned page unmounting, for example) it is written again. If your app writes a different `lang` (with `useHead`, for example), yours stays. `dir`, while it is missing or still the module's, follows whatever `lang` is, the module's or yours (`rtl` for ar, he, fa, ur).

*Pages that fix their own language.* Some pages take their language from the URL, for example SEO landing pages in each language, and set it themselves. Mark them in the page:

```ts
// pages/convert/[pair].vue
definePageMeta({ localeFlow: { pinned: true } })
```

On a pinned route, in `after-hydration` mode:

- The module does not call `$i18n.setLocale`, on load or on navigation, and does not save changes of `$i18n.locale`, so the locale the page sets is never taken as the user's choice. `useLocale().locale` follows `$i18n` there.
- `useLocale().setLocale(code)` still saves the choice and updates `preference`, but it does not switch the page and does not navigate. If the page has a version in the chosen language, navigate to it yourself. A switcher on a pinned page has to call `useLocale().setLocale`: a direct `$i18n.setLocale` there changes the text but is not saved.
- Going to a route without the flag applies the saved choice or the browser language, as on any other route.

Set the page's locale in the page itself (its `<script setup>` or a composable it calls), not in route middleware or a navigation guard. The module checks a locale change against the route already committed, so a change made in a guard, before the pinned route is current, counts as the user's choice and is saved.

`prefix` mode ignores the flag: there the URL always decides and the route's locale is saved.

**`prefix`** is for `prefix` and `prefix_except_default`. The URL decides the language. In this mode `useLocale().setLocale()` only saves the choice. A language switcher should navigate with `switchLocalePath` from `@nuxtjs/i18n`; the module then saves the locale of the route you land on.

To test a component or store that reads `$localeFlow` or `useLocale()` without a Nuxt build, call `setupLocaleFlow` from `locale-flow/nuxt/testing`. It runs the plugin's logic on an object that looks like the Nuxt app and returns the same handle, but it does not set `nuxtApp.$localeFlow`: the test assigns it, as the example does. Unlike the module, it does not load `@nuxt/kit` or `#app`.

```ts
import { createApp, ref } from 'vue'
import { setupLocaleFlow } from 'locale-flow/nuxt/testing'

const hooks: Array<() => unknown> = []
const nuxtApp = {
  vueApp: createApp({}),
  hook: (_name: 'app:mounted', fn: () => unknown) => void hooks.push(fn),
  $i18n: { localeCodes: ['en', 'es'], locale: ref('en'), setLocale: async () => {} },
  $localeFlow: undefined as unknown,
}

const handle = setupLocaleFlow(nuxtApp, { mode: 'after-hydration', storage: 'cookie' })
nuxtApp.$localeFlow = handle // what the plugin's provide does
handle?.setLocale('es')
console.log(handle?.locale.value, handle?.preference.value)
for (const fn of hooks) await fn() // what Nuxt does after the app has mounted
```

If the code under test calls `useNuxtApp()`, mock it to return this `nuxtApp` object.

`nuxtApp` needs `vueApp`, `hook` (the client path calls `hook('app:mounted', fn)`, or `hook('app:created', fn)` when `payload.serverRendered` is `false`, or is missing and the document has a `__NUXT_DATA__` script with `data-ssr="false"`) and `$i18n` (`localeCodes`, `locale`, `setLocale`). `ssrContext`, `payload` and `$router` (an object with a `currentRoute` ref, for pinned routes) are optional. Without `$i18n` it warns and returns `undefined`. The third argument, `{ server: true }`, forces the server behaviour.

For a prefixed site, the root page can send returning visitors to their language. Put `localeRedirectScript` in the head of `/`. In pages and components, import the helpers from `locale-flow/nuxt/links`: `locale-flow/nuxt` is the module itself and loads `@nuxt/kit`, which only runs in Node.

```ts
import { localeRedirectScript } from 'locale-flow/nuxt/links'

useHead({
  script: [{
    innerHTML: localeRedirectScript({
      available: ['en', 'es'],
      storageKey: 'locale-flow',      // the module's `key`
      storage: 'cookie',
      defaultLocale: 'en',            // only for prefix_except_default: no redirect when it is the pick
    }),
  }],
})
```

It reads the saved locale or the browser languages and calls `location.replace(base + locale + '/')`. `base` defaults to `/`.

`alternateLinks` builds the `hreflang` links, with `x-default`:

```ts
import { alternateLinks } from 'locale-flow/nuxt/links'

useHead({
  link: alternateLinks({
    siteUrl: 'https://example.com',
    path: '/about',
    locales: [{ code: 'en', prefix: '' }, { code: 'es', prefix: '/es' }],
    xDefault: '/about',
  }),
})
```

## React

```tsx
import i18next from 'i18next'
import { createLocaleStore, localStorageStorage } from 'locale-flow'
import { LocaleProvider, useLocale } from 'locale-flow/react'

const store = createLocaleStore({
  available: ['en', 'es'],
  storage: localStorageStorage('locale'),
  onChange: (state) => i18next.changeLanguage(state.locale),
})
void store.ready.then((state) => i18next.changeLanguage(state.locale))

root.render(
  <LocaleProvider store={store}>
    <App />
  </LocaleProvider>,
)

function Picker() {
  const { preference, systemValue, setLocale, options } = useLocale()
  return (
    <select value={preference} onChange={(e) => setLocale(e.target.value)}>
      <option value={systemValue}>Automatic</option>
      {options.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
    </select>
  )
}
```

`useLocale()` re-renders when the state changes. You can also pass the store directly: `useLocale(store)`.

The React adapter is for client-rendered apps. During a server render the store has no browser languages, so its state can differ from the client's and React reports a hydration mismatch.

## Angular

The snippet uses `provideAppInitializer`, which needs Angular 19 or later. On Angular 17 and 18, use `{ provide: APP_INITIALIZER, multi: true, useFactory: ... }` instead: call `inject(TranslateService)` and `injectLocale()` in the factory, and return the async function that does the rest.

```ts
// app.config.ts
import { inject, provideAppInitializer } from '@angular/core'
import { TranslateService } from '@ngx-translate/core'
import { localStorageStorage } from 'locale-flow'
import { injectLocale, provideLocaleFlow } from 'locale-flow/angular'
import { firstValueFrom, skip } from 'rxjs'

export const appConfig = {
  providers: [
    provideLocaleFlow({ available: ['en', 'es', 'ar'], storage: localStorageStorage('app:locale') }),
    provideAppInitializer(async () => {
      const translate = inject(TranslateService)
      const l = injectLocale()
      await l.store.ready
      const first = firstValueFrom(translate.use(l.locale()))
      l.locale$.pipe(skip(1)).subscribe((locale) => translate.use(locale))
      await first
    }),
  ],
}
```

`injectLocale()` returns `locale` and `preference` (signals), `locale$` (an observable that emits the current value on subscribe), `systemValue`, `setLocale`, `options` and `store`. The store is destroyed with the injector. The initializer above waits for the saved choice and its translations, so the first render is already in the right language. A full app is in [`examples/angular-app`](https://github.com/abdell1999/locale-flow/tree/main/examples/angular-app).

## Browser extensions

`createExtensionLocale` uses the extension's UI language and the navigator languages as preferences, and `chrome.i18n` for the messages.

```ts
import { createExtensionLocale } from 'locale-flow/chrome'
import { extensionStorage } from 'locale-flow'

export const i18n = createExtensionLocale({
  available: ['en', 'es', 'pt_BR'],
  defaultLocale: 'en',               // the manifest's default_locale
  storage: extensionStorage('locale', 'sync'),
})

await i18n.ready
i18n.t('greeting', 'Ana')            // $1 in messages.json
i18n.subscribe(() => render())       // after the messages of a new locale have loaded
await i18n.setLocale('es')           // saved, and the Spanish messages loaded
```

- `i18n.setLocale(value)` calls `store.setLocale(value)` and resolves once the choice is saved and the messages of the new locale have loaded or failed (`onError` is called as usual). It never rejects, and a call overtaken by a newer one still resolves. An unknown value throws a `RangeError` right away. `store.setLocale` also works, but only waits for the write.

- With WXT or another wrapper, pass its API object as `api` (`createExtensionLocale({ api: browser, ... })`) instead of relying on the `browser` and `chrome` globals. The same `api` argument exists on `extensionStorage(key, area, api)`, `extensionPreferences(api)`, `loadMessages` and `loadMessagesBatch` (as an option) and `registerLocaleRelay({ api })`.
- While the preference is the system value, `t()` is `chrome.i18n.getMessage`. After the user chooses a language, `t()` loads that locale's `_locales/<locale>/messages.json`. It looks in the chosen locale, then in `defaultLocale`, then in `chrome.i18n`, and finally returns the key. It never throws.
- If the messages of a locale cannot be loaded (a missing file, invalid JSON, no reply from the background), the locale falls back as above and `onError` is called once with `{ locale, context, error }` (type `LocaleLoadError`). Errors thrown by the hook are ignored.
- On extension pages the last resolved locale is kept in `localStorage` under `locale-flow:last-locale` and used as the first guess for `<html lang dir>` while the extension storage is read, so the page does not flash the browser's language. The stored choice always wins once it is read. Pass `rememberLocale: false` to turn this off. Content scripts never touch the document.
- Locale names such as `pt-BR` map to the `pt_BR` folder.
- Placeholders, `$1` to `$9` and `$` follow chrome.i18n, checked against Chrome 159: a run of `$` loses one (`$$` → `$`), a missing substitution is empty, and a lone `$` is dropped with the character after it. Chrome refuses to load an extension with an unknown `$NAME$` or with `$1$UNIT$`; `t()` leaves an unknown `$NAME$` as written and reads `$1$UNIT$` as `$1` followed by `$UNIT$`. Chrome returns nothing for more than 9 substitutions; `t()` ignores the extra ones. `formatMessage(entry, substitutions)` exposes that formatting.
- Content scripts get the messages from the background. Create the store with `context: 'content'` and register the relay once in the background script:

```ts
// background.ts
import { registerLocaleRelay } from 'locale-flow/chrome'
registerLocaleRelay()

// content.ts
import { extensionStorage } from 'locale-flow'
import { createExtensionLocale } from 'locale-flow/chrome'

const i18n = createExtensionLocale({ available: ['en', 'es'], context: 'content', storage: extensionStorage('locale', 'sync') })
```

With `context: 'content'` the store never touches the page's document. The relay keeps each loaded folder in memory and answers one request for several locales at once (`locale-flow:messages-batch`); a content script that talks to an older relay from 0.1.0 asks once per locale instead, so extensions with mixed versions keep working. A failed load is not cached, and the relay's reply carries the error text for the content script's `onError`. For a single locale the relay answers with `{ type: 'locale-flow:messages:reply', messages }`, and the content script ignores any other reply, so other `onMessage` listeners in your background cannot feed it a wrong object. If no reply arrives within `relayTimeout` ms (4000 by default), the content script uses `chrome.i18n` and `ready` still resolves.

## Development

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm build
pnpm lint
```

## License

MIT, by Abdellah (abdell1999).
