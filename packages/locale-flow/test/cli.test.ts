// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const fx = (name: string) => fileURLToPath(new URL(`./fixtures/check/${name}`, import.meta.url))

function run(...args: string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [cli, ...args], (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
      resolve({ code, stdout, stderr })
    })
  })
}

describe('locale-flow check', () => {
  it('exits 0 on a clean directory', async () => {
    const r = await run('check', fx('clean'), '--base', 'en')
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('0 errors, 0 warnings')
  })

  it('exits 1 with grouped problems and the count line', async () => {
    const r = await run('check', fx('json'), '--base', 'en', '--plurals', '--untranslated')
    expect(r.code).toBe(1)
    expect(r.stdout).toMatch(/^es$/m)
    expect(r.stdout).toContain('  error es.json extra: ')
    expect(r.stdout).toContain('  warning es.json ok: ')
    expect(r.stdout.trimEnd().split('\n').pop()).toBe('4 errors, 1 warnings')
  })

  it('exits 1 naming the file for invalid JSON', async () => {
    const r = await run('check', fx('invalid'), '--base', 'en')
    expect(r.code).toBe(1)
    expect(r.stdout).toContain('es.json')
    expect(r.stdout).toContain('1 errors, 0 warnings')
  })

  it('accepts --format, --allow-extra and --default-locale', async () => {
    const r = await run('check', fx('chrome'), '--base', 'en', '--format', 'chrome', '--default-locale', 'fr', '--allow-extra')
    expect(r.stdout).toMatch(/\d+ errors, \d+ warnings$/m)
  })

  it('exits 2 with usage on bad usage', async () => {
    for (const args of [[], ['nope'], ['check'], ['check', fx('clean')], ['check', fx('clean'), '--base', 'en', '--format', 'xml']]) {
      const r = await run(...args)
      expect(r.code, args.join(' ')).toBe(2)
      expect(r.stderr).toContain('Usage: locale-flow check')
    }
  })

  it('accepts a repeatable --ignore-locale and --brace-placeholders', async () => {
    const r = await run('check', fx('json'), '--base', 'en', '--plurals', '--ignore-locale', 'es', '--ignore-locale', 'zh', '--brace-placeholders')
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('0 errors')
  })

  it('needs every repeated --ignore-locale: one ignored locale still fails', async () => {
    const one = await run('check', fx('json'), '--base', 'en', '--plurals', '--ignore-locale', 'es')
    expect(one.code).toBe(1)
    expect(one.stdout).toMatch(/^zh$/m)
    expect(one.stdout).not.toMatch(/^es$/m)
    const both = await run('check', fx('json'), '--base', 'en', '--plurals', '--ignore-locale', 'es', '--ignore-locale', 'zh')
    expect(both.code).toBe(0)
  })

  it('--brace-placeholders fails a chrome mismatch that passes without it', async () => {
    const off = await run('check', fx('chrome-brace'), '--base', 'en')
    expect(off.code).toBe(0)
    const on = await run('check', fx('chrome-brace'), '--base', 'en', '--brace-placeholders')
    expect(on.code).toBe(1)
    expect(on.stdout).toContain('placeholders differ')
  })
})
