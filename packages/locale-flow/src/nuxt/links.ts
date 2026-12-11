// Framework-free helpers for Nuxt sites: no @nuxt/kit, no Vue.
import { pickLocaleScript } from '../core/pick'

export interface LocaleRedirectScriptOptions {
  /** Locale codes the site ships, each served under `base + code + '/'`. */
  available: string[]
  /** Default `'en'`. */
  fallback?: string
  /** Cookie name or localStorage key the locale is saved under (the module's `key`). */
  storageKey: string
  /** Default `'cookie'`. */
  storage?: 'cookie' | 'localStorage'
  /** Default `'/'`. A trailing `/` is added when missing. */
  base?: string
  aliases?: Record<string, string>
  /** Saved value meaning "follow the system". Default `'system'`. */
  systemValue?: string
  /**
   * For `prefix_except_default`: the unprefixed default locale. When it is the pick, the script
   * does not redirect (the page at `base` already is that locale).
   */
  defaultLocale?: string
}

/** JSON safe to embed in an inline `<script>`, also for pre-ES2019 parsers. */
function inlineJson(value: unknown): string {
  return escapeSeparators(JSON.stringify(value).replace(/</g, '\\u003c'))
}

/** U+2028/U+2029 can only occur inside string literals here, where `\u2028` means the same. */
function escapeSeparators(code: string): string {
  return code.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

/**
 * Source of an inline script for a root page (`/`) of a site with prefixed routes:
 * reads the saved locale (as `cookieStorage` / `localStorageStorage` write it), else the
 * browser languages, and does `location.replace(base + locale + '/')`, except when the pick is
 * `defaultLocale` (it stays on `base`). ES2017, no imports.
 */
export function localeRedirectScript(opts: LocaleRedirectScriptOptions): string {
  let base = typeof opts.base === 'string' && opts.base ? opts.base : '/'
  if (!base.endsWith('/')) base += '/'
  // pickLocaleScript already escapes `<` in its JSON; only the line separators are left.
  const pick = escapeSeparators(
    pickLocaleScript({
      available: opts.available,
      fallback: opts.fallback,
      aliases: opts.aliases,
      systemValue: opts.systemValue,
    }),
  )
  const defaultLocale = typeof opts.defaultLocale === 'string' && opts.defaultLocale ? opts.defaultLocale : null
  const useLocalStorage = opts.storage === 'localStorage'
  const read = useLocalStorage
    ? 's=localStorage.getItem(k)'
    : "var c=String(document.cookie||'').split(';');" +
      "for(var i=0;i<c.length;i++){var e=c[i].indexOf('=');" +
      'if(e>=0&&c[i].slice(0,e).trim()===k){s=decodeURIComponent(c[i].slice(e+1).trim());break}}'
  return (
    '(function(){' +
    `var k=${inlineJson(opts.storageKey)},b=${inlineJson(base)},s=null,p=[];` +
    `try{${read}}catch(x){s=null}` +
    'try{var n=navigator;p=n.languages&&n.languages.length?n.languages:[n.language]}catch(x){p=[]}' +
    `var l=(${pick})(s,p),d=${inlineJson(defaultLocale)};` +
    'if(d===null||String(l).toLowerCase()!==String(d).toLowerCase())location.replace(b+l+"/")' +
    '})()'
  )
}

export interface AlternateLinksOptions {
  /** Origin, e.g. `https://example.com` (a trailing `/` is ignored). */
  siteUrl: string
  /** Route path without the locale prefix, e.g. `/about`. */
  path: string
  /** `prefix` is `''` for the unprefixed default locale. `hreflang` defaults to `code`. */
  locales: { code: string; hreflang?: string; prefix: string }[]
  /** Path for `x-default`, e.g. `/` or `/about`. */
  xDefault: string
}

export interface AlternateLink {
  rel: 'alternate'
  hreflang: string
  href: string
}

/** Joins URL parts with exactly one `/` between them; a part that is only `/` keeps a trailing slash. */
function joinUrl(base: string, ...parts: string[]): string {
  let out = base.replace(/\/+$/, '')
  for (const part of parts) {
    if (!part) continue
    const trimmed = part.replace(/^\/+/, '')
    out = out.replace(/\/+$/, '') + '/' + trimmed
  }
  return out
}

/** `<link rel="alternate" hreflang>` entries for `useHead`, one per locale plus `x-default`. */
export function alternateLinks(opts: AlternateLinksOptions): AlternateLink[] {
  const links: AlternateLink[] = opts.locales.map((l) => ({
    rel: 'alternate',
    hreflang: l.hreflang ?? l.code,
    href: joinUrl(opts.siteUrl, l.prefix, opts.path),
  }))
  links.push({ rel: 'alternate', hreflang: 'x-default', href: joinUrl(opts.siteUrl, opts.xDefault) })
  return links
}
