import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '#app': fileURLToPath(new URL('./test/nuxt/app-stub.ts', import.meta.url)),
      'locale-flow/vue': fileURLToPath(new URL('./src/vue/index.ts', import.meta.url)),
    },
  },
  test: { environment: 'happy-dom' },
})
