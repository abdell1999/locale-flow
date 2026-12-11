import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyDocumentLang, isRtl } from '../../src/core/document'

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('lang')
  document.documentElement.removeAttribute('dir')
})

describe('isRtl', () => {
  it('is true for ar, he, fa, ur by base language', () => {
    for (const t of ['ar', 'he', 'fa', 'ur', 'ar-EG', 'fa_IR', 'UR']) expect(isRtl(t)).toBe(true)
  })
  it('is false otherwise and for garbage', () => {
    for (const t of ['en', 'zh_CN', 'ha', '', '*', 'en-']) expect(isRtl(t)).toBe(false)
  })
})

describe('applyDocumentLang', () => {
  it('ar → <html lang="ar" dir="rtl">', () => {
    applyDocumentLang('ar')
    expect(document.documentElement.getAttribute('lang')).toBe('ar')
    expect(document.documentElement.getAttribute('dir')).toBe('rtl')
  })
  it('zh_CN → lang="zh-CN" dir="ltr"', () => {
    applyDocumentLang('zh_CN')
    expect(document.documentElement.getAttribute('lang')).toBe('zh-CN')
    expect(document.documentElement.getAttribute('dir')).toBe('ltr')
  })
  it('uses the document passed in', () => {
    const doc = document.implementation.createHTMLDocument('x')
    applyDocumentLang('he', doc)
    expect(doc.documentElement.getAttribute('dir')).toBe('rtl')
    expect(document.documentElement.hasAttribute('dir')).toBe(false)
  })
  it('does nothing without a document', () => {
    vi.stubGlobal('document', undefined)
    expect(() => applyDocumentLang('en')).not.toThrow()
  })
})
