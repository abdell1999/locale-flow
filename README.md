# locale-flow

Choose, remember and apply the user's language, in one small framework-free package with adapters for Vue, Nuxt, React, Angular and browser extensions, plus a checker for translation files. It does not translate: that stays with vue-i18n, i18next, ngx-translate or `chrome.i18n`.

The npm package is [`locale-flow`](packages/locale-flow); its README has the detection rules, the API and one example per adapter: [packages/locale-flow/README.md](packages/locale-flow/README.md).

## Install

```sh
npm install locale-flow
```

Each framework is an optional peer dependency, so only the one you use is needed.

## Quick look

```ts
import { pickLocale } from 'locale-flow'

// The browser asks for Austrian German; you ship German and English.
pickLocale({ preferences: ['de-AT', 'en-US'], available: ['de', 'en'] }) // 'de'
```

## Nuxt

The module sits on top of `@nuxtjs/i18n`, which keeps doing the translating:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxtjs/i18n', 'locale-flow/nuxt'],
  i18n: { detectBrowserLanguage: false },   // plus your locales; locale-flow picks the language
})
```

`useLocale()` is auto-imported:

```vue
<script setup lang="ts">
const { locale, setLocale } = useLocale()
</script>

<template>
  <button @click="setLocale('es')">{{ locale }}</button>
</template>
```

The options, prerendered sites and pages with a fixed language are in the [Nuxt section](packages/locale-flow/README.md#nuxt) of the package README.

## Angular example

A working Angular app with ngx-translate is in [`examples/angular-app`](examples/angular-app). The example uses the workspace copy of the package, which resolves to its `dist` folder, so build the package first:

```sh
pnpm install
pnpm build
pnpm -C examples/angular-app start
```

Then open http://localhost:4200.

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
