// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { checkCatalogs, checkLocales, readCatalogs } from '../../src/check'

const fx = (name: string) => fileURLToPath(new URL(`../fixtures/check/${name}`, import.meta.url))
const pick = (ps: { code: string; locale: string; key?: string; file?: string }[], code: string) =>
  ps.filter((p) => p.code === code).map((p) => [p.locale, p.key, p.file])

describe('json format', () => {
  it('reports every rule in one call', async () => {
    const r = await checkLocales({
      dir: fx('json'), base: 'en', plurals: true, untranslated: true,
    })
    const ps = r.problems
    expect(pick(ps, 'extra-key')).toEqual([['es', 'extra', 'es.json']])
    expect(pick(ps, 'placeholder-mismatch')).toEqual([['es', 'hello', 'es.json']])
    expect(pick(ps, 'empty')).toEqual([['zh', 'ok', 'zh.json']])
    expect(pick(ps, 'plural-count')).toEqual([['es', 'menu.items', 'es.json']])
    expect(pick(ps, 'untranslated')).toEqual([['es', 'ok', 'es.json']])
    expect(ps.find((p) => p.code === 'untranslated')?.severity).toBe('warning')
    expect(r.errors).toBe(4)
    expect(r.warnings).toBe(1)
  })

  it('reports missing keys and allows extras on request', () => {
    const cats = { en: { '': { a: '1', b: { c: '2' } } }, es: { '': { a: 'x', z: 'y' } } }
    const ps = checkCatalogs(cats, 'json', { base: 'en', allowExtraKeys: true })
    expect(ps).toMatchObject([{ code: 'missing-key', locale: 'es', key: 'b.c', file: 'es.json', severity: 'error' }])
  })

  it('single-form languages accept one plural form', () => {
    const cats = { en: { '': { n: 'a | b' } }, zh: { '': { n: 'x' } }, de: { '': { n: 'x' } } }
    const ps = checkCatalogs(cats, 'json', { base: 'en', plurals: true })
    expect(pick(ps, 'plural-count')).toEqual([['de', 'n', 'de.json']])
    const ps2 = checkCatalogs(cats, 'json', { base: 'en', plurals: { singleForm: ['de'] } })
    expect(pick(ps2, 'plural-count')).toEqual([['zh', 'n', 'zh.json']])
  })

  it('placeholders compare as sets', () => {
    const cats = { en: { '': { a: '{x} {y} {x}' } }, es: { '': { a: '{ y } {x}' } } }
    expect(checkCatalogs(cats, 'json', { base: 'en' })).toEqual([])
  })

  it('flattens arrays and treats null as empty', () => {
    const cats = { en: { '': { l: ['a', 'b'], n: 'x' } }, es: { '': { l: ['a'], n: null } } }
    const ps = checkCatalogs(cats, 'json', { base: 'en' })
    expect(pick(ps, 'missing-key')).toEqual([['es', 'l.1', 'es.json']])
    expect(pick(ps, 'empty')).toEqual([['es', 'n', 'es.json']])
  })

  it('vueSyntax flags @, stray braces and | without plurals', () => {
    const cats = {
      en: { '': { ok: "Mail {'@'}x {name} {'{'}", at: 'a', br: 'b', pipe: 'c', pipe2: 'd' } },
      es: { '': { ok: "Mail {'@'}x {name} {'{'}", at: 'a@b.com', br: 'x { y', pipe: 'a | b', pipe2: 'a | b' } },
    }
    const ps = checkCatalogs(cats, 'json', { base: 'en', vueSyntax: true })
    expect(pick(ps, 'vue-syntax').map((p) => p[1])).toEqual(['at', 'br', 'pipe', 'pipe2'])
    const ps2 = checkCatalogs(cats, 'json', { base: 'en', vueSyntax: true, plurals: true })
    expect(pick(ps2, 'vue-syntax').map((p) => p[1])).toEqual(['at', 'br'])
  })

  it('untranslated skips ignore list and values without letters', () => {
    const cats = { en: { '': { a: 'Same', b: 'OK', c: '123', d: 'Same' } }, es: { '': { a: 'Same', b: 'OK', c: '123', d: 'Otro' } } }
    const ps = checkCatalogs(cats, 'json', { base: 'en', untranslated: { ignore: ['OK'] } })
    expect(pick(ps, 'untranslated')).toEqual([['es', 'a', 'es.json']])
  })
})

describe('namespaced format', () => {
  it('compares file by file and reports missing files', async () => {
    const r = await checkLocales({ dir: fx('namespaced'), base: 'en' })
    expect(r.problems.map((p) => [p.code, p.locale, p.file, p.key])).toEqual([
      ['missing-key', 'es', 'common.json', 'save'],
      ['missing-key', 'es', 'share.json', 'share'],
    ])
  })
})

describe('chrome format', () => {
  it('checks placeholders, locale names and default locale', async () => {
    const r = await checkLocales({ dir: fx('chrome'), base: 'en', defaultLocale: 'fr' })
    const ps = r.problems
    expect(pick(ps, 'placeholder-mismatch')).toEqual([['es', 'greet', 'messages.json']])
    expect(pick(ps, 'unknown-chrome-locale')).toEqual([['pt', undefined, undefined], ['zh', undefined, undefined]])
    expect(ps.filter((p) => p.code === 'unknown-chrome-locale').every((p) => p.severity === 'warning')).toBe(true)
    expect(pick(ps, 'missing-default-locale')).toEqual([['fr', undefined, undefined]])
    expect(ps.find((p) => p.code === 'missing-default-locale')?.severity).toBe('error')
  })

  it('compares the placeholders key set and empty messages', () => {
    const cats = {
      en: { '': { a: { message: 'Hi $NAME$', placeholders: { name: { content: '$1' } } } } },
      es: { '': { a: { message: 'Hola $name$', placeholders: { other: { content: '$1' } } } } },
      fr: { '': { a: { message: ' ' } } },
    }
    const ps = checkCatalogs(cats, 'chrome', { base: 'en' })
    expect(pick(ps, 'placeholder-mismatch').map((p) => p[0])).toEqual(['es', 'fr'])
    expect(pick(ps, 'empty')).toEqual([['fr', 'a', 'messages.json']])
  })
})

describe('robustness', () => {
  it('invalid JSON is an unreadable-file error naming the file', async () => {
    const r = await checkLocales({ dir: fx('invalid'), base: 'en' })
    expect(r.problems).toMatchObject([{ code: 'unreadable-file', severity: 'error', locale: 'es', file: 'es.json' }])
  })

  it('missing base locale is reported, not thrown', async () => {
    const r = await checkLocales({ dir: fx('nobase'), base: 'en' })
    expect(r.problems).toMatchObject([{ code: 'missing-base', severity: 'error', locale: 'en' }])
  })

  it('a missing directory does not throw', async () => {
    const r = await checkLocales({ dir: fx('does-not-exist'), base: 'en' })
    expect(r.problems[0]).toMatchObject({ code: 'unreadable-file', severity: 'error' })
  })

  it('auto-detects the format', async () => {
    expect((await readCatalogs(fx('json'))).format).toBe('json')
    expect((await readCatalogs(fx('namespaced'))).format).toBe('namespaced')
    expect((await readCatalogs(fx('chrome'))).format).toBe('chrome')
    expect((await readCatalogs(fx('json'), 'json')).catalogs.en['']).toBeTruthy()
  })

  it('sorts problems by locale, file, key', () => {
    const cats = { en: { '': { a: '1', b: '2' } }, fr: { '': {} }, es: { '': {} } }
    const ps = checkCatalogs(cats, 'json', { base: 'en' })
    expect(ps.map((p) => `${p.locale}:${p.key}`)).toEqual(['es:a', 'es:b', 'fr:a', 'fr:b'])
  })
})

describe('messages', () => {
  it('placeholder mismatch message has no double braces', () => {
    const cats = { en: { '': { a: '{count} items' } }, es: { '': { a: 'elementos' } } }
    const ps = checkCatalogs(cats, 'json', { base: 'en' })
    expect(ps[0].message).toBe('placeholders differ: expected {count}, got {}')
    const chrome = {
      en: { '': { a: { message: 'Hi $1' } } },
      es: { '': { a: { message: 'Hola' } } },
    }
    expect(checkCatalogs(chrome, 'chrome', { base: 'en' })[0].message).toBe('placeholders differ: expected $1, got {}')
  })
})

describe('fix wave: check rules', () => {
  it('a dropped list placeholder {0} is a mismatch', () => {
    const cats = { en: { '': { a: '{0} of {1}', b: '{ 0 } items' } }, es: { '': { a: '{0} de', b: '{0} elementos' } } }
    const ps = checkCatalogs(cats, 'json', { base: 'en' })
    expect(pick(ps, 'placeholder-mismatch')).toEqual([['es', 'a', 'es.json']])
    expect(ps.find((p) => p.key === 'a')?.message).toBe('placeholders differ: expected {0}, {1}, got {0}')
  })

  it('vueSyntax accepts linked messages @:key, @.modifier:key and @:(key)', () => {
    const text = { a: 'See @:common.ok', b: '@.lower:greeting!', c: 'x @:(nested.key) y', d: '@.capitalize:(a-b)' }
    const cats = { en: { '': text }, es: { '': text } }
    expect(pick(checkCatalogs(cats, 'json', { base: 'en', vueSyntax: true }), 'vue-syntax')).toEqual([])
  })

  it('vueSyntax still flags a bare or malformed @', () => {
    const cats = { en: { '': { a: 'x', b: 'x', c: 'x' } }, es: { '': { a: 'a@b.com', b: '@:', c: '@.lower x' } } }
    expect(pick(checkCatalogs(cats, 'json', { base: 'en', vueSyntax: true }), 'vue-syntax').map((p) => p[1])).toEqual(['a', 'b', 'c'])
  })

  it('chrome: $1$UNIT$ is $1 plus the named placeholder $unit$', () => {
    const chrome = {
      en: { '': { a: { message: '$1$UNIT$', placeholders: { unit: { content: 'kg' } } } } },
      es: { '': { a: { message: '$1 $UNIT$', placeholders: { unit: { content: 'kg' } } } } },
      fr: { '': { a: { message: '$1', placeholders: { unit: { content: 'kg' } } } } },
    }
    const ps = checkCatalogs(chrome, 'chrome', { base: 'en' })
    expect(pick(ps, 'placeholder-mismatch')).toEqual([['fr', 'a', 'messages.json']])
  })
})

describe('CLDR plural forms without the count', () => {
  const en = { pathCount: { one: '{count} path', other: '{count} paths' } }

  it('a form may leave out the count when a sibling category uses it', () => {
    const cats = { en: { '': en }, ar: { '': { pathCount: { one: 'مسار واحد', other: '{count} مسارات' } } } }
    expect(pick(checkCatalogs(cats, 'json', { base: 'en' }), 'placeholder-mismatch')).toEqual([])
  })

  it('still reports a placeholder the base does not have', () => {
    const cats = { en: { '': en }, ar: { '': { pathCount: { one: '{count} {extra}', other: '{count} مسارات' } } } }
    expect(pick(checkCatalogs(cats, 'json', { base: 'en' }), 'placeholder-mismatch')).toEqual([['ar', 'pathCount.one', 'ar.json']])
  })

  it('needs a sibling category in the base', () => {
    const cats = { en: { '': { settings: { one: '{n} x' } } }, ar: { '': { settings: { one: 'x' } } } }
    expect(pick(checkCatalogs(cats, 'json', { base: 'en' }), 'placeholder-mismatch')).toEqual([['ar', 'settings.one', 'ar.json']])
  })

  it('needs a sibling in the same locale that uses it', () => {
    const cats = { en: { '': en }, ar: { '': { pathCount: { one: 'مسار', other: 'مسارات' } } } }
    expect(pick(checkCatalogs(cats, 'json', { base: 'en' }), 'placeholder-mismatch').map((p) => p[1])).toEqual(['pathCount.one', 'pathCount.other'])
  })

  it('works for chrome _locales messages', () => {
    const msg = (message: string) => ({ message })
    const cats = {
      en: { '': { 'n.one': msg('$1 path'), 'n.other': msg('$1 paths') } },
      ar: { '': { 'n.one': msg('path'), 'n.other': msg('$1 paths') } },
      fr: { '': { 'n.one': msg('$1 $2'), 'n.other': msg('$1 paths') } },
    }
    expect(pick(checkCatalogs(cats, 'chrome', { base: 'en' }), 'placeholder-mismatch')).toEqual([['fr', 'n.one', 'messages.json']])
  })
})

describe('ignoreLocales', () => {
  const cats = {
    en: { '': { a: 'Hi {name}' } },
    es: { '': { a: 'Hola' } },
    'zh-CN': { '': { a: 'x' } },
  }
  it('skips a listed locale, by tag or by Chrome folder name', () => {
    expect(checkCatalogs(cats, 'json', { base: 'en' }).map((p) => p.locale)).toEqual(['es', 'zh-CN'])
    expect(checkCatalogs(cats, 'json', { base: 'en', ignoreLocales: ['zh_CN'] }).map((p) => p.locale)).toEqual(['es'])
    expect(checkCatalogs(cats, 'json', { base: 'en', ignoreLocales: ['ES', 'zh-cn'] })).toEqual([])
  })
  it('ignores an entry that names the base or the default locale (no-op, never an error)', () => {
    const ps = checkCatalogs(cats, 'json', { base: 'en', ignoreLocales: ['en', 'es'], defaultLocale: 'es' })
    expect(ps.map((p) => p.locale)).toEqual(['es', 'zh-CN'])
    expect(checkCatalogs(cats, 'json', { base: 'en', ignoreLocales: ['EN'] }).map((p) => p.locale)).toEqual(['es', 'zh-CN'])
  })
  it('also drops unreadable-file problems and chrome locale warnings of an ignored locale', async () => {
    const r = await checkLocales({ dir: fx('chrome'), base: 'en', ignoreLocales: ['zh', 'pt'] })
    expect(r.problems.filter((p) => p.code === 'unknown-chrome-locale')).toEqual([])
    const bad = await checkLocales({ dir: fx('invalid'), base: 'en', ignoreLocales: ['es'] })
    expect(bad.problems.filter((p) => p.locale === 'es')).toEqual([])
  })
})

describe('bracePlaceholders', () => {
  const chrome = (en: string, es: string) => ({
    en: { '': { a: { message: en } } },
    es: { '': { a: { message: es } } },
  })
  it('reports {name} tokens that differ from the base (chrome)', () => {
    const ps = checkCatalogs(chrome('Scale {x} by {y}', 'Escala {x}'), 'chrome', { base: 'en', bracePlaceholders: true })
    expect(ps).toHaveLength(1)
    expect(ps[0]).toMatchObject({ severity: 'error', code: 'placeholder-mismatch', locale: 'es', key: 'a', message: 'placeholders differ: expected {x}, {y}, got {x}' })
  })
  it('accepts reordered tokens and is off by default', () => {
    expect(checkCatalogs(chrome('{x} by {y}', '{y} por {x}'), 'chrome', { base: 'en', bracePlaceholders: true })).toEqual([])
    expect(checkCatalogs(chrome('{x}', 'nada'), 'chrome', { base: 'en' })).toEqual([])
  })
  it('reports a token the translation adds when the base has none', () => {
    const ps = checkCatalogs(chrome('Scale', 'Escala {x}'), 'chrome', { base: 'en', bracePlaceholders: true })
    expect(ps).toHaveLength(1)
    expect(ps[0]).toMatchObject({ code: 'placeholder-mismatch', severity: 'error', locale: 'es', message: 'placeholders differ: expected {}, got {x}' })
  })
  it('does not apply the plural-form allowance (a missing token is always reported)', () => {
    const cats = {
      en: { '': { 'n.one': { message: 'One' }, 'n.other': { message: '{count} items' } } },
      es: { '': { 'n.one': { message: 'Uno' }, 'n.other': { message: '{count} cosas' } } },
    }
    expect(checkCatalogs(cats, 'chrome', { base: 'en', bracePlaceholders: true })).toEqual([])
    const bad = {
      en: { '': { 'n.one': { message: '{count} item' }, 'n.other': { message: '{count} items' } } },
      es: { '': { 'n.one': { message: 'Uno' }, 'n.other': { message: '{count} cosas' } } },
    }
    expect(checkCatalogs(bad, 'chrome', { base: 'en', bracePlaceholders: true })).toHaveLength(1)
  })
  it('does nothing for json and namespaced formats', () => {
    const cats = { en: { '': { a: '{x}' } }, es: { '': { a: '{x}' } } }
    expect(checkCatalogs(cats, 'json', { base: 'en', bracePlaceholders: true })).toEqual([])
  })
})

describe('ignoreLocales with a real Chrome folder', () => {
  it('matches a zh_CN folder with the tag zh-CN', async () => {
    const opts = { dir: fx('chrome-brace'), base: 'en', bracePlaceholders: true }
    expect((await checkLocales(opts)).problems.some((p) => p.locale === 'zh_CN')).toBe(true)
    const r = await checkLocales({ ...opts, ignoreLocales: ['zh-CN'] })
    expect(r.problems).toEqual([])
  })
})
