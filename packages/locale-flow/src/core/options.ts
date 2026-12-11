import { parseTag } from './tags'

function displayName(tag: string, of: string): string | undefined {
  try {
    const DisplayNames = (globalThis as any).Intl?.DisplayNames as typeof Intl.DisplayNames | undefined
    if (typeof DisplayNames !== 'function') return undefined
    const name = new DisplayNames([tag], { type: 'language' }).of(of)
    return typeof name === 'string' && name !== '' ? name : undefined
  } catch {
    return undefined
  }
}

function capitalize(name: string, tag: string): string {
  const first = String.fromCodePoint(name.codePointAt(0)!)
  let upper: string
  try {
    upper = first.toLocaleUpperCase(tag)
  } catch {
    upper = first.toUpperCase()
  }
  return upper + name.slice(first.length)
}

/**
 * Options for a language picker: each locale named in its own language.
 * Uses the base language name unless another entry shares it (then the full tag).
 * `names` overrides; without `Intl.DisplayNames`, or for tags it rejects, the code.
 */
export function localeOptions(
  available: readonly string[],
  opts: { names?: Record<string, string> } = {},
): { code: string; name: string }[] {
  const list = Array.isArray(available) ? available.filter((c): c is string => typeof c === 'string') : []
  const langs = list.map((code) => parseTag(code)?.language)
  return list.map((code, i) => {
    const override = opts.names?.[code]
    if (typeof override === 'string') return { code, name: override }
    const tag = code.trim().replace(/_/g, '-')
    const lang = langs[i]
    const shared = lang !== undefined && langs.some((l, j) => j !== i && l === lang)
    const name = displayName(tag, lang === undefined || shared ? tag : lang)
    return { code, name: name === undefined ? code : capitalize(name, tag) }
  })
}
