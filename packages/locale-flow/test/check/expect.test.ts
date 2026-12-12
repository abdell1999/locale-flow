// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import { expectLocales } from '../../src/check'

const fx = (name: string) => fileURLToPath(new URL(`../fixtures/check/${name}`, import.meta.url))

afterEach(() => vi.restoreAllMocks())

describe('expectLocales', () => {
  it('resolves on a clean catalog set', async () => {
    await expect(expectLocales({ dir: fx('clean'), base: 'en' })).resolves.toBeUndefined()
  })

  it('rejects listing every error with locale, file, key and code', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const err = await expectLocales({ dir: fx('json'), base: 'en', plurals: true }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    const msg = (err as Error).message
    expect(msg).toContain('locale-flow: 4 error(s) in ')
    expect(msg).toContain('es/es.json extra: ')
    expect(msg).toContain('(extra-key)')
    expect(msg).toContain('es/es.json hello: placeholders differ')
    expect(msg).toContain('(placeholder-mismatch)')
    expect(msg).toContain('zh/zh.json ok: ')
    expect(msg).toContain('(plural-count)')
  })

  it('names the file when JSON is invalid', async () => {
    await expect(expectLocales({ dir: fx('invalid'), base: 'en' })).rejects.toThrow(/es\/es\.json: cannot read es\.json.*\(unreadable-file\)/)
  })

  it('warns once per warning and still resolves', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(expectLocales({ dir: fx('clean'), base: 'en', untranslated: true })).resolves.toBeUndefined()
    expect(warn).not.toHaveBeenCalled()
    const warn2 = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(expectLocales({ dir: fx('json'), base: 'en', untranslated: true, allowExtraKeys: true })).rejects.toThrow()
    expect(warn2).toHaveBeenCalledTimes(1)
    expect(warn2.mock.calls[0][0]).toContain('es/es.json ok: ')
  })

  it('passes ignoreLocales to the checker', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(expectLocales({ dir: fx('json'), base: 'en', plurals: true, ignoreLocales: ['es', 'zh'] })).resolves.toBeUndefined()
  })

  it('passes bracePlaceholders to the checker', async () => {
    await expect(expectLocales({ dir: fx('chrome-brace'), base: 'en' })).resolves.toBeUndefined()
    await expect(expectLocales({ dir: fx('chrome-brace'), base: 'en', bracePlaceholders: true })).rejects.toThrow(/zh_CN\/messages\.json scale: placeholders differ.*\(placeholder-mismatch\)/)
  })
})
