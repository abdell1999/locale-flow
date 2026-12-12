import { defineConfig } from 'tsup'

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/check/index.ts',
    'src/chrome/index.ts',
    'src/vue/index.ts',
    'src/react/index.ts',
    'src/angular/index.ts',
    'src/nuxt/module.ts',
    'src/nuxt/links.ts',
    'src/nuxt/runtime/plugin.ts',
    'src/nuxt/testing.ts',
    'src/cli.ts',
  ],
  format: ['esm'],
  dts: true,
  clean: true,
  // `locale-flow/vue` stays a bare import in the runtime plugin (setup.ts) so the app's useLocale and the plugin share one module.
  external: ['#app', '#imports', '@nuxt/kit', 'nuxt', 'vue', 'react', '@angular/core', 'rxjs', 'locale-flow/vue'],
})
