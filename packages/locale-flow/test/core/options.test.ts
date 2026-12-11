import { afterEach, describe, expect, it, vi } from 'vitest'
import { localeOptions } from '../../src/core/options'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('localeOptions', () => {
  it('names each locale in its own language, capitalized', () => {
    expect(localeOptions(['es', 'en', 'zh'])).toEqual([
      { code: 'es', name: 'Español' },
      { code: 'en', name: 'English' },
      { code: 'zh', name: '中文' },
    ])
  })
  it('uses the full tag when two entries share a language', () => {
    const [a, b] = localeOptions(['zh-CN', 'zh-TW'])
    expect(a.code).toBe('zh-CN')
    expect(b.code).toBe('zh-TW')
    expect(a.name).not.toBe(b.name)
    expect(a.name).toMatch(/^中文/)
  })
  it('uses the base language when only one entry has it', () => {
    expect(localeOptions(['pt_BR', 'en'])[0]).toEqual({ code: 'pt_BR', name: 'Português' })
  })
  it('names override', () => {
    expect(localeOptions(['es', 'en'], { names: { es: 'Castellano' } })).toEqual([
      { code: 'es', name: 'Castellano' },
      { code: 'en', name: 'English' },
    ])
  })
  it('falls back to the code without Intl.DisplayNames', () => {
    vi.stubGlobal('Intl', { ...Intl, DisplayNames: undefined })
    expect(localeOptions(['es'])).toEqual([{ code: 'es', name: 'es' }])
  })
  it('falls back to the code for invalid tags', () => {
    expect(localeOptions(['not a tag'])).toEqual([{ code: 'not a tag', name: 'not a tag' }])
  })
})
