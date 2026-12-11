// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const pkgDir = fileURLToPath(new URL('../../', import.meta.url))
const pkg = JSON.parse(readFileSync(`${pkgDir}package.json`, 'utf8'))

describe('locale-flow/nuxt/links', () => {
  it('is its own export, apart from the module', () => {
    expect(pkg.exports['./nuxt/links']).toEqual({ types: './dist/nuxt/links.d.ts', import: './dist/nuxt/links.js' })
    expect(pkg.exports['./nuxt']).toBeDefined()
    expect(pkg.exports['./package.json']).toBe('./package.json')
  })

  it('the built entry never imports @nuxt/kit, nuxt or vue', async () => {
    const code = readFileSync(`${pkgDir}dist/nuxt/links.js`, 'utf8')
    expect(code).not.toMatch(/@nuxt\/kit|from ['"]nuxt|from ['"]vue|#app/)
    const mod = await import('locale-flow/nuxt/links')
    expect(typeof mod.alternateLinks).toBe('function')
    expect(typeof mod.localeRedirectScript).toBe('function')
  })

  it('declares @nuxt/kit (and @nuxt/schema, used by the types) as optional peers', () => {
    for (const name of ['@nuxt/kit', '@nuxt/schema']) {
      expect(pkg.peerDependencies[name]).toBe('^3 || ^4')
      expect(pkg.peerDependenciesMeta[name]).toEqual({ optional: true })
    }
  })
})
