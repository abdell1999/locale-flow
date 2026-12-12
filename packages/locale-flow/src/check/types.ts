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
  /** Locales to skip entirely, as tags (`zh-CN`) or Chrome folder names (`zh_CN`). Entries naming `base` or `defaultLocale` are ignored. */
  ignoreLocales?: string[]
  /** Chrome format only: also compare the `{name}` tokens of each message against the base. Other formats ignore it. Unlike the default comparison it does not apply the plural-form allowance. */
  bracePlaceholders?: boolean
}

export type Catalog = Record<string, unknown>
