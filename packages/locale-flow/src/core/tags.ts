export interface ParsedTag {
  language: string
  script?: string
  region?: string
}

/** Trim, `_` to `-`, lowercase. Returns '' for unusable input. */
export function normalizeTag(tag: string): string {
  if (typeof tag !== 'string') return ''
  return tag.trim().replace(/_/g, '-').toLowerCase()
}

/** Parse a BCP 47-ish tag. Extra subtags (variants, extensions) are ignored. */
export function parseTag(tag: string): ParsedTag | null {
  const normalized = normalizeTag(tag)
  if (!normalized) return null
  const parts = normalized.split('-')
  if (parts.some((p) => p === '')) return null
  const [language, ...rest] = parts
  if (!/^[a-z]{2,3}$/.test(language)) return null
  const result: ParsedTag = { language }
  let i = 0
  if (rest[i] && /^[a-z]{4}$/.test(rest[i])) result.script = rest[i++]
  if (rest[i] && /^(?:[a-z]{2}|\d{3})$/.test(rest[i])) result.region = rest[i]
  return result
}

const TRADITIONAL_REGIONS = new Set(['tw', 'hk', 'mo'])

/** Script of a tag: explicit, or inferred for Chinese. Undefined otherwise. */
export function scriptOf(tag: string): string | undefined {
  const parsed = parseTag(tag)
  if (!parsed) return undefined
  if (parsed.script) return parsed.script
  if (parsed.language === 'zh') return parsed.region && TRADITIONAL_REGIONS.has(parsed.region) ? 'hant' : 'hans'
  return undefined
}
