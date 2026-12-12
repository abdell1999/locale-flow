import { afterEach, describe, expect, it } from 'vitest'
import { browserPreferences, extensionPreferences, parseAcceptLanguage } from '../../src/core/preferences'

const g = globalThis as any

afterEach(() => {
  delete g.browser
  delete g.chrome
})

describe('parseAcceptLanguage', () => {
  it('sorts by q, drops q=0 and *', () => {
    expect(parseAcceptLanguage('fr;q=0.5, en-US, *;q=0.1, de;q=0, es;q=0.8')).toEqual(['en-US', 'es', 'fr'])
  })
  it('is stable for ties', () => {
    expect(parseAcceptLanguage('a1, b2, c3')).toEqual(['a1', 'b2', 'c3'])
  })
  it('handles empty and junk', () => {
    expect(parseAcceptLanguage(undefined)).toEqual([])
    expect(parseAcceptLanguage(null)).toEqual([])
    expect(parseAcceptLanguage('')).toEqual([])
    expect(parseAcceptLanguage(',, ;q=1, fr;q=abc, es ; q=0.5')).toEqual(['es'])
  })
})

describe('browserPreferences', () => {
  it('uses languages', () => {
    expect(browserPreferences({ languages: ['es-ES', 'en'], language: 'es-ES' })).toEqual(['es-ES', 'en'])
  })
  it('falls back to language', () => {
    expect(browserPreferences({ languages: [], language: 'es-ES' })).toEqual(['es-ES'])
  })
  it('returns [] when nothing', () => {
    expect(browserPreferences({ languages: undefined as any, language: undefined as any })).toEqual([])
  })
  it('reads the real navigator by default', () => {
    expect(Array.isArray(browserPreferences())).toBe(true)
  })
})

describe('extensionPreferences', () => {
  it('puts the UI language first, deduped', () => {
    const nav = Object.getOwnPropertyDescriptor(globalThis.navigator, 'languages')
    Object.defineProperty(globalThis.navigator, 'languages', { value: ['es-ES', 'en'], configurable: true })
    g.browser = { i18n: { getUILanguage: () => 'es' } }
    expect(extensionPreferences()).toEqual(['es', 'es-ES', 'en'])
    g.browser = { i18n: { getUILanguage: () => 'ES-es' } }
    expect(extensionPreferences()).toEqual(['ES-es', 'en'])
    if (nav) Object.defineProperty(globalThis.navigator, 'languages', nav)
  })
  it('uses navigator only without the API', () => {
    Object.defineProperty(globalThis.navigator, 'languages', { value: ['fr'], configurable: true })
    expect(extensionPreferences()).toEqual(['fr'])
  })
  it('survives a throwing API', () => {
    Object.defineProperty(globalThis.navigator, 'languages', { value: ['fr'], configurable: true })
    g.browser = { i18n: { getUILanguage: () => { throw new Error('x') } } }
    expect(extensionPreferences()).toEqual(['fr'])
  })
  it('uses the API object passed in, without globals', () => {
    Object.defineProperty(globalThis.navigator, 'languages', { value: ['fr'], configurable: true })
    expect(extensionPreferences({ i18n: { getUILanguage: () => 'de' } })).toEqual(['de', 'fr'])
  })
})
