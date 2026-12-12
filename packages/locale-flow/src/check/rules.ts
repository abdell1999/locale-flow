import { normalizeTag, parseTag } from '../core/tags'
import { CHROME_LOCALES } from './chrome-locales'
import type { Catalog, CheckOptions, LocaleFormat, LocaleProblem, ProblemCode } from './types'

const DEFAULT_SINGLE_FORM = ['zh', 'ja', 'ko', 'vi', 'th', 'id', 'ms']
// Named `{name}` and list `{0}` interpolation.
const PLACEHOLDER = /\{\s*([A-Za-z0-9_][\w.]*)\s*\}/g
// Chrome `$NAME$` (tried first, like chrome.i18n; the name needs a non-digit, so `$1$UNIT$`
// is `$1` + `$UNIT$`) and `$1`…`$9`.
const CHROME_TOKEN = /\$([A-Za-z0-9_@]*[A-Za-z_@][A-Za-z0-9_@]*)\$|\$([1-9])/g
// vue-i18n linked message: `@:key`, `@.modifier:key`, `@:(key)`.
const LINKED = /^@(?:\.\w+)?:(?:[\w.-]+|\([\w.-]+\))/

type Leaf = unknown

/** Flatten nested objects with `.`; arrays by index. Empty containers are skipped. */
export function flatten(value: unknown, prefix = '', out: Map<string, Leaf> = new Map()): Map<string, Leaf> {
  if (value !== null && typeof value === 'object') {
    const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value)
    for (const [k, v] of entries) flatten(v, prefix ? `${prefix}.${k}` : k, out)
    return out
  }
  if (prefix) out.set(prefix, value)
  return out
}

function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
}

function webPlaceholders(text: string): Set<string> {
  const names = new Set<string>()
  for (const m of text.matchAll(PLACEHOLDER)) names.add(m[1])
  return names
}

function chromePlaceholders(message: string, placeholders: unknown): Set<string> {
  const tokens = new Set<string>()
  const text = message.replace(/\$\$/g, '')
  for (const m of text.matchAll(CHROME_TOKEN)) {
    tokens.add(m[2] ? `$${m[2]}` : `$${m[1].toLowerCase()}$`)
  }
  if (placeholders && typeof placeholders === 'object') {
    for (const name of Object.keys(placeholders)) tokens.add(`placeholders.${name.toLowerCase()}`)
  }
  return tokens
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((x) => b.has(x))
}
const show = (s: Set<string>, chrome: boolean): string =>
  s.size === 0 ? '{}' : [...s].sort().map((x) => (chrome ? x : `{${x}}`)).join(', ')

function splitPlural(text: string): string[] {
  return text.split(/(?<!\\)\|/)
}

/** Returns the first Vue-i18n syntax issue in `text`, or null. */
export function vueSyntaxIssue(text: string, pluralsOn: boolean): string | null {
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '{') {
      const rest = text.slice(i)
      const m = /^\{\s*'(?:[^'\\]|\\.)*'\s*\}/.exec(rest) ?? /^\{\s*\w[\w.]*\s*\}/.exec(rest)
      if (!m) return 'unescaped "{" (use {name} or {\'{\'})'
      i += m[0].length - 1
    } else if (c === '}') {
      return 'unescaped "}" (use {\'}\'})'
    } else if (c === '@') {
      const linked = LINKED.exec(text.slice(i))
      if (!linked) return 'unescaped "@" (use {\'@\'} or a linked message @:key)'
      i += linked[0].length - 1
    } else if (c === '|' && !pluralsOn) {
      return 'unescaped "|" (use {\'|\'})'
    }
  }
  return null
}

interface Ctx {
  problems: LocaleProblem[]
  options: CheckOptions
  chrome: boolean
}

function add(ctx: Ctx, severity: 'error' | 'warning', code: ProblemCode, locale: string, file: string | undefined, key: string | undefined, message: string) {
  const p: LocaleProblem = { severity, code, locale, message }
  if (file) p.file = file
  if (key !== undefined) p.key = key
  ctx.problems.push(p)
}

/** The text compared for a key: the value itself, or `.message` for chrome. */
function textOf(v: unknown, chrome: boolean): string | undefined {
  if (chrome) {
    if (v && typeof v === 'object') {
      const m = (v as Record<string, unknown>).message
      return typeof m === 'string' ? m : undefined
    }
    return undefined
  }
  return typeof v === 'string' ? v : undefined
}

function flattenFor(catalog: Catalog, chrome: boolean): Map<string, Leaf> {
  return chrome ? new Map(Object.entries(catalog)) : flatten(catalog)
}

function pluralsOpt(options: CheckOptions): { on: boolean; single: string[] } {
  const p = options.plurals
  if (!p) return { on: false, single: [] }
  return { on: true, single: (typeof p === 'object' && p.singleForm ? p.singleForm : DEFAULT_SINGLE_FORM).map((s) => s.toLowerCase()) }
}

function checkValueRules(ctx: Ctx, locale: string, file: string, key: string, value: unknown) {
  const { options, chrome } = ctx
  const empty = chrome
    ? isEmptyValue(textOf(value, true))
    : isEmptyValue(value)
  if (empty) {
    add(ctx, 'error', 'empty', locale, file, key, `empty text for "${key}"`)
    return
  }
  const text = textOf(value, chrome)
  if (text !== undefined && !chrome && options.vueSyntax) {
    const issue = vueSyntaxIssue(text, pluralsOpt(options).on)
    if (issue) add(ctx, 'error', 'vue-syntax', locale, file, key, `${issue} in "${key}"`)
  }
}

const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other']

/**
 * Placeholders of the other plural categories of `key` (`n.one` -> `n.other`, ...) in `flat`.
 * Empty when `key` does not end in a CLDR category or has no sibling there.
 */
function pluralSiblings(flat: Map<string, Leaf>, key: string, chrome: boolean): Set<string>[] {
  const dot = key.lastIndexOf('.')
  if (dot < 0 || !PLURAL_CATEGORIES.includes(key.slice(dot + 1))) return []
  const prefix = key.slice(0, dot + 1)
  const out: Set<string>[] = []
  for (const [k, v] of flat) {
    if (k === key || !k.startsWith(prefix) || !PLURAL_CATEGORIES.includes(k.slice(prefix.length))) continue
    const text = textOf(v, chrome)
    if (text !== undefined) out.push(chrome ? chromePlaceholders(text, (v as Record<string, unknown>).placeholders) : webPlaceholders(text))
  }
  return out
}

/** A plural form may drop a placeholder that a sibling category of the same message keeps (CLDR `one` often omits the count). */
function pluralFormLeavesOutCount(bflat: Map<string, Leaf>, flat: Map<string, Leaf>, key: string, chrome: boolean, bp: Set<string>, lp: Set<string>): boolean {
  if ([...lp].some((x) => !bp.has(x))) return false
  if (pluralSiblings(bflat, key, chrome).length === 0) return false
  const siblings = pluralSiblings(flat, key, chrome)
  return [...bp].filter((x) => !lp.has(x)).every((x) => siblings.some((s) => s.has(x)))
}

function checkPair(ctx: Ctx, locale: string, file: string, key: string, baseValue: unknown, value: unknown, bflat: Map<string, Leaf>, flat: Map<string, Leaf>) {
  const { options, chrome } = ctx
  const bt = textOf(baseValue, chrome)
  const t = textOf(value, chrome)
  if (bt === undefined || t === undefined) return
  const bp = chrome ? chromePlaceholders(bt, (baseValue as Record<string, unknown>).placeholders) : webPlaceholders(bt)
  const lp = chrome ? chromePlaceholders(t, (value as Record<string, unknown>).placeholders) : webPlaceholders(t)
  if (!sameSet(bp, lp) && !pluralFormLeavesOutCount(bflat, flat, key, chrome, bp, lp)) {
    add(ctx, 'error', 'placeholder-mismatch', locale, file, key,
      `placeholders differ: expected ${show(bp, chrome)}, got ${show(lp, chrome)}`)
  }
  if (chrome && options.bracePlaceholders) {
    const bb = webPlaceholders(bt)
    const lb = webPlaceholders(t)
    if (!sameSet(bb, lb)) {
      add(ctx, 'error', 'placeholder-mismatch', locale, file, key,
        `placeholders differ: expected ${show(bb, false)}, got ${show(lb, false)}`)
    }
  }
  const pl = pluralsOpt(options)
  if (pl.on && !chrome) {
    const expected = splitPlural(bt).length
    if (expected > 1) {
      const got = splitPlural(t).length
      const lang = parseTag(locale)?.language
      const ok = got === expected || (got === 1 && lang !== undefined && pl.single.includes(lang))
      if (!ok) add(ctx, 'error', 'plural-count', locale, file, key, `plural forms differ: expected ${expected}, got ${got}`)
    }
  }
  if (options.untranslated && t === bt && /\p{L}/u.test(t)) {
    const ignore = typeof options.untranslated === 'object' ? options.untranslated.ignore ?? [] : []
    if (!ignore.includes(t)) add(ctx, 'warning', 'untranslated', locale, file, key, `"${key}" is identical to the base text`)
  }
}

/** True when `locale` is listed in `ignoreLocales` (tag or Chrome folder name). Never true for the base or `defaultLocale`. */
export function isIgnoredLocale(locale: string, options: CheckOptions): boolean {
  if (!options.ignoreLocales?.length) return false
  const n = normalizeTag(locale)
  if (n === normalizeTag(options.base) || (options.defaultLocale && n === normalizeTag(options.defaultLocale))) return false
  return options.ignoreLocales.some((l) => normalizeTag(l) === n)
}

function problemFile(format: LocaleFormat, locale: string, file: string): string {
  if (format === 'json') return `${locale}.json`
  if (format === 'chrome') return 'messages.json'
  return file
}

export function checkCatalogs(
  catalogs: Record<string, Record<string, Catalog>>,
  format: LocaleFormat,
  options: CheckOptions,
): LocaleProblem[] {
  const chrome = format === 'chrome'
  const ctx: Ctx = { problems: [], options, chrome }
  const locales = Object.keys(catalogs).filter((l) => !isIgnoredLocale(l, options))

  if (chrome) {
    for (const l of locales) {
      if (!CHROME_LOCALES.includes(l)) {
        add(ctx, 'warning', 'unknown-chrome-locale', l, undefined, undefined, `"${l}" is not a locale name Chrome accepts`)
      }
    }
    if (options.defaultLocale && !locales.includes(options.defaultLocale)) {
      add(ctx, 'error', 'missing-default-locale', options.defaultLocale, undefined, undefined,
        `default locale "${options.defaultLocale}" has no folder`)
    }
  }

  const base = catalogs[options.base]
  if (!base) {
    add(ctx, 'error', 'missing-base', options.base, undefined, undefined, `no catalog found for base locale "${options.base}"`)
    return sortProblems(ctx.problems)
  }

  for (const locale of locales) {
    const files = locale === options.base ? Object.keys(base) : [...new Set([...Object.keys(base), ...Object.keys(catalogs[locale])])]
    for (const file of files) {
      const pf = problemFile(format, locale, file)
      const baseCat = base[file]
      const cat = catalogs[locale][file]
      const bflat = baseCat ? flattenFor(baseCat, chrome) : new Map<string, Leaf>()
      const flat = cat ? flattenFor(cat, chrome) : new Map<string, Leaf>()
      if (locale !== options.base) {
        for (const key of bflat.keys()) {
          if (!flat.has(key)) add(ctx, 'error', 'missing-key', locale, pf, key, `missing key "${key}"`)
        }
        if (!options.allowExtraKeys) {
          for (const key of flat.keys()) {
            if (!bflat.has(key)) add(ctx, 'error', 'extra-key', locale, pf, key, `extra key "${key}" not in base locale`)
          }
        }
      }
      for (const [key, value] of flat) {
        checkValueRules(ctx, locale, pf, key, value)
        if (locale !== options.base && bflat.has(key)) checkPair(ctx, locale, pf, key, bflat.get(key), value, bflat, flat)
      }
    }
  }
  return sortProblems(ctx.problems)
}

const cmp = (a: string | undefined, b: string | undefined) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0)

export function sortProblems(problems: LocaleProblem[]): LocaleProblem[] {
  return problems
    .map((p, i) => [p, i] as const)
    .sort(([a, i], [b, j]) => cmp(a.locale, b.locale) || cmp(a.file, b.file) || cmp(a.key, b.key) || i - j)
    .map(([p]) => p)
}
