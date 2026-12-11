import { describe, expect, it } from 'vitest'
import { normalizeTag, parseTag, scriptOf } from '../../src/core/tags'

describe('tags', () => {
  it('normalizes', () => {
    expect(normalizeTag(' zh_CN ')).toBe('zh-cn')
    expect(normalizeTag(undefined as any)).toBe('')
  })
  it('parses', () => {
    expect(parseTag('ca-ES-valencia')).toEqual({ language: 'ca', region: 'es' })
    expect(parseTag('sr-Latn-RS')).toEqual({ language: 'sr', script: 'latn', region: 'rs' })
    expect(parseTag('es-419')).toEqual({ language: 'es', region: '419' })
    for (const bad of ['', '*', 'en-', 'i-klingon', undefined, null]) expect(parseTag(bad as any)).toBeNull()
  })
  it('scriptOf', () => {
    expect(scriptOf('zh-TW')).toBe('hant'); expect(scriptOf('zh-HK')).toBe('hant'); expect(scriptOf('zh_MO')).toBe('hant')
    expect(scriptOf('zh')).toBe('hans'); expect(scriptOf('zh-SG')).toBe('hans'); expect(scriptOf('zh-Hant-CN')).toBe('hant')
    expect(scriptOf('pt-BR')).toBeUndefined()
  })
})
