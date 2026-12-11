import { parseTag } from './tags'

const RTL = new Set(['ar', 'he', 'fa', 'ur'])

/** True for right-to-left languages (ar, he, fa, ur), by base language. */
export function isRtl(locale: string): boolean {
  return RTL.has(parseTag(locale)?.language ?? '')
}

/**
 * Set `<html lang dir>`: `lang` is the tag with `-` separators (`zh_CN` → `zh-CN`),
 * `dir` is `rtl` or `ltr`. Does nothing when there is no document.
 */
export function applyDocumentLang(locale: string, doc?: Document): void {
  try {
    const d = doc ?? (typeof document === 'undefined' ? undefined : document)
    const el = d?.documentElement
    if (!el || typeof locale !== 'string') return
    el.setAttribute('lang', locale.trim().replace(/_/g, '-'))
    el.setAttribute('dir', isRtl(locale) ? 'rtl' : 'ltr')
  } catch {
    // ignore: no usable document
  }
}
