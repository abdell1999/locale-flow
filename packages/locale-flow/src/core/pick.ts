export interface PickLocaleOptions {
  /** Stored choice. `systemValue` or a value not in `available` is ignored. */
  saved?: string | null
  /** User preferences, most preferred first (e.g. `navigator.languages`). */
  preferences: readonly (string | null | undefined)[]
  /** Locales the app ships, as the app writes them. Order gives no priority. */
  available: readonly string[]
  /** Default `'en'`. Used if available, else `available[0]`. */
  fallback?: string
  /** Preference tag (compared normalized) to an entry of `available`. */
  aliases?: Record<string, string>
  /** Saved value meaning "follow the system". Default `'system'`. */
  systemValue?: string
}

/**
 * Pick the initial locale. Returns an entry of `available` verbatim.
 *
 * Must stay self-contained and in ES2017 syntax: `pickLocaleScript` embeds
 * `pickLocale.toString()` in an inline script, so the body may not reference
 * anything outside itself (no imports, no module helpers).
 */
export function pickLocale(options: PickLocaleOptions): string {
  const available: readonly string[] = Array.isArray(options.available) ? options.available : []
  const fallback = typeof options.fallback === 'string' ? options.fallback : 'en'
  const systemValue = typeof options.systemValue === 'string' ? options.systemValue : 'system'
  const aliases = options.aliases && typeof options.aliases === 'object' ? options.aliases : {}
  const preferences = Array.isArray(options.preferences) ? options.preferences : []

  const norm = (tag: unknown): string => (typeof tag === 'string' ? tag.trim().replace(/_/g, '-').toLowerCase() : '')

  // Same rules as parseTag/scriptOf in tags.ts (kept inline on purpose; a test checks they agree).
  const parse = (tag: unknown): { language: string; script: string | undefined } | null => {
    const n = norm(tag)
    if (!n) return null
    const parts = n.split('-')
    for (let k = 0; k < parts.length; k++) if (parts[k] === '') return null
    const language = parts[0]
    if (!/^[a-z]{2,3}$/.test(language)) return null
    let i = 1
    let script: string | undefined
    let region: string | undefined
    if (parts[i] && /^[a-z]{4}$/.test(parts[i])) script = parts[i++]
    if (parts[i] && /^(?:[a-z]{2}|\d{3})$/.test(parts[i])) region = parts[i]
    if (!script && language === 'zh') script = region === 'tw' || region === 'hk' || region === 'mo' ? 'hant' : 'hans'
    return { language: language, script: script }
  }

  const find = (tag: unknown): string | undefined => {
    const n = norm(tag)
    if (!n) return undefined
    for (let k = 0; k < available.length; k++) if (norm(available[k]) === n) return available[k]
    return undefined
  }

  const normAliases: Record<string, unknown> = {}
  const aliasKeys = Object.keys(aliases)
  for (let k = 0; k < aliasKeys.length; k++) normAliases[norm(aliasKeys[k])] = aliases[aliasKeys[k]]

  if (norm(options.saved) !== norm(systemValue)) {
    const saved = find(options.saved)
    if (saved !== undefined) return saved
  }

  for (let p = 0; p < preferences.length; p++) {
    const pref = preferences[p]
    const n = norm(pref)
    if (!n) continue

    if (Object.prototype.hasOwnProperty.call(normAliases, n)) {
      const aliased = find(normAliases[n])
      if (aliased !== undefined) return aliased
    }

    const exact = find(pref)
    if (exact !== undefined) return exact

    const parsed = parse(pref)
    if (!parsed) continue
    let base: string | undefined
    let variant: string | undefined
    for (let k = 0; k < available.length; k++) {
      const cand = parse(available[k])
      if (!cand || cand.language !== parsed.language) continue
      if (parsed.script && cand.script && parsed.script !== cand.script) continue
      if (norm(available[k]) === parsed.language) {
        base = available[k]
        break
      }
      if (variant === undefined) variant = available[k]
    }
    if (base !== undefined) return base
    if (variant !== undefined) return variant
  }

  const fb = find(fallback)
  if (fb !== undefined) return fb
  return available.length > 0 ? available[0] : fallback
}

/**
 * Source of a JS expression that evaluates to `(saved, preferences) => string`,
 * with the given options baked in. For inline `<script>` tags that must pick the
 * locale before the app loads. The emitted code is ES2017.
 */
export function pickLocaleScript(options: Omit<PickLocaleOptions, 'saved' | 'preferences'>): string {
  return `(function(o){return function(saved,preferences){return (${pickLocale.toString()})(Object.assign({},o,{saved:saved,preferences:preferences}))}})(${JSON.stringify(options).replace(/</g, '\\u003c')})`
}
