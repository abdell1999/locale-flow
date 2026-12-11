import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/check/index.ts', 'src/chrome/index.ts', 'src/vue/index.ts', 'src/cli.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
})
