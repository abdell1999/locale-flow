import { normalizeTag } from './tags'

function extensionApi(): any {
  const g = globalThis as any
  return g.browser ?? g.chrome
}

function clean(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return list.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
}

/** Languages the browser reports: `languages`, else `[language]`, else `[]`. */
export function browserPreferences(
  nav: Pick<Navigator, 'languages' | 'language'> | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): string[] {
  try {
    if (!nav) return []
    const list = clean(nav.languages)
    if (list.length) return list
    return clean([nav.language])
  } catch {
    return []
  }
}

/** Extension UI language first, then the navigator languages, deduped by normalized tag. */
export function extensionPreferences(): string[] {
  const result: string[] = []
  try {
    const ui = extensionApi()?.i18n?.getUILanguage?.()
    if (typeof ui === 'string' && ui.trim()) result.push(ui)
  } catch {
    // ignore: fall back to navigator languages
  }
  result.push(...browserPreferences())
  const seen = new Set<string>()
  return result.filter((tag) => {
    const key = normalizeTag(tag)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Tags of an Accept-Language header by q descending (stable), without q=0 and `*`. */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (typeof header !== 'string') return []
  const entries: { tag: string; q: number }[] = []
  for (const part of header.split(',')) {
    const [rawTag, ...params] = part.split(';')
    const tag = rawTag.trim()
    if (!tag || tag === '*') continue
    let q = 1
    for (const p of params) {
      const m = /^\s*q\s*=\s*(.*?)\s*$/i.exec(p)
      if (m) q = /^\d+(?:\.\d+)?$/.test(m[1]) ? Number(m[1]) : 0
    }
    if (q > 0) entries.push({ tag, q })
  }
  return entries
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => b.q - a.q || a.i - b.i)
    .map((e) => e.tag)
}
