import { describe, expect, it } from 'vitest'
import { pickLocale, pickLocaleScript } from '../../src/core/pick'
import { parseTag, scriptOf } from '../../src/core/tags'
import { optsOf, pickRows } from './pick.cases'

function runScript(row: (typeof pickRows)[number]) {
  const { saved, preferences, ...rest } = optsOf(row)
  const fn = new Function('return ' + pickLocaleScript(rest))() as (s: unknown, p: unknown) => string
  return fn(saved, preferences)
}

describe('pickLocale', () => {
  it.each(pickRows)('%s', (...row) => {
    expect(pickLocale(optsOf(row))).toBe(row[7])
  })

  it('never throws on odd input', () => {
    expect(() => pickLocale({ preferences: [1 as any, {} as any], available: ['en'], aliases: { '': 'en' } })).not.toThrow()
    expect(pickLocale({ saved: 42 as any, preferences: [1 as any], available: ['en'] })).toBe('en')
  })

  it('pickLocaleScript is an expression returning the same answer', () => {
    for (const row of pickRows) expect(runScript(row), row[0]).toBe(row[7])
  })

  it('pickLocaleScript is safe inside a <script> tag and avoids post-ES2017 syntax', () => {
    const src = pickLocaleScript({ available: ['en', '</script><b>'], fallback: 'en' })
    expect(src).not.toContain('</script>')
    expect(src).not.toMatch(/\?\.|\?\?|\.\.\.|\bclass\b|\basync\b/)
    expect(new Function('return ' + src)()(null, ['</script><b>'])).toBe('</script><b>')
  })

  it('inlined script logic agrees with tags.ts', () => {
    const tags = [
      'zh', 'zh-CN', 'zh-SG', 'zh-TW', 'zh-HK', 'zh-MO', 'zh-Hans', 'zh-Hant', 'zh-Hant-TW', 'zh-Hans-HK',
      'sr', 'sr-Latn', 'sr-Cyrl', 'sr-RS', 'pt', 'pt-BR', 'en-US',
    ]
    for (const a of tags) {
      for (const b of tags) {
        if (a === b) continue
        const pa = parseTag(a)!
        const pb = parseTag(b)!
        const sa = scriptOf(a)
        const sb = scriptOf(b)
        const compatible = pa.language === pb.language && (!sa || !sb || sa === sb)
        const got = pickLocale({ preferences: [a], available: ['qq', b], fallback: 'qq' })
        expect(got, `${a} -> ${b}`).toBe(compatible ? b : 'qq')
      }
    }
  })
})
