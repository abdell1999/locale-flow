export type LocaleFormat = 'json' | 'namespaced' | 'chrome'
export type ProblemCode =
  | 'missing-key' | 'extra-key' | 'empty' | 'placeholder-mismatch' | 'plural-count'
  | 'vue-syntax' | 'untranslated' | 'unknown-chrome-locale' | 'missing-default-locale'
  | 'missing-base' | 'unreadable-file'

export interface LocaleProblem {
  severity: 'error' | 'warning'
  code: ProblemCode
  locale: string
  file?: string
  key?: string
  message: string
}

export interface CheckOptions {
  base: string
  allowExtraKeys?: boolean
  plurals?: boolean | { singleForm?: string[] }
  vueSyntax?: boolean
  untranslated?: boolean | { ignore?: string[] }
  defaultLocale?: string
}

export type Catalog = Record<string, unknown>
