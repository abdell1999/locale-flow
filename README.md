# locale-flow

Choose, remember and apply the user's language, in one small framework-free package with adapters for Vue, Nuxt, React, Angular and browser extensions, plus a checker for translation files. It does not translate: that stays with vue-i18n, i18next, ngx-translate or `chrome.i18n`.

The npm package is [`locale-flow`](packages/locale-flow); its README has the detection rules, the API and one example per adapter: [packages/locale-flow/README.md](packages/locale-flow/README.md).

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
