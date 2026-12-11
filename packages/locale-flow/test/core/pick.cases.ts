// Shared table for pick.test.ts and pick.dist.test.ts.
// Row: [name, saved, preferences, available, fallback, aliases, systemValue, expected]
export type PickRow = [
  string,
  string | null | undefined,
  (string | null | undefined)[],
  string[],
  string | undefined,
  Record<string, string> | undefined,
  string | undefined,
  string,
]

export const pickRows: PickRow[] = [
  ['saved wins', 'es', ['en-US'], ['en', 'es'], undefined, undefined, undefined, 'es'],
  ["saved 'system' ignored", 'system', ['es-ES'], ['en', 'es'], undefined, undefined, undefined, 'es'],
  ['saved unavailable ignored', 'fr', ['es'], ['en', 'es'], undefined, undefined, undefined, 'es'],
  ['user order beats available order', undefined, ['de-AT', 'en-US'], ['en', 'de'], undefined, undefined, undefined, 'de'],
  ['exact before language', undefined, ['pt-BR'], ['pt-PT', 'pt-BR'], undefined, undefined, undefined, 'pt-BR'],
  ['bare base before region', undefined, ['pt-BR'], ['pt-PT', 'pt'], undefined, undefined, undefined, 'pt'],
  ['first regional variant', undefined, ['pt-BR'], ['en', 'pt-PT'], undefined, undefined, undefined, 'pt-PT'],
  ['traditional not simplified', undefined, ['zh-TW'], ['en', 'zh-CN'], undefined, undefined, undefined, 'en'],
  ['traditional to traditional', undefined, ['zh-HK'], ['zh-CN', 'zh-TW'], undefined, undefined, undefined, 'zh-TW'],
  ['simplified to bare zh', undefined, ['zh-CN'], ['en', 'zh'], undefined, undefined, undefined, 'zh'],
  ['explicit scripts differ', undefined, ['sr-Latn'], ['en', 'sr-Cyrl'], undefined, undefined, undefined, 'en'],
  ['underscore and case, verbatim return', undefined, ['ZH-cn'], ['en', 'zh_CN'], undefined, undefined, undefined, 'zh_CN'],
  ['empty preferences', undefined, [], ['es', 'en'], undefined, undefined, undefined, 'en'],
  ['fallback not available', undefined, ['ja'], ['es', 'fr'], 'en', undefined, undefined, 'es'],
  ['custom fallback', undefined, ['ja'], ['es', 'en'], 'es', undefined, undefined, 'es'],
  [
    'alias',
    undefined,
    ['ca-valencia'],
    ['es-ES', 'ca-ES', 'ca-ES-valencia'],
    undefined,
    { 'ca-valencia': 'ca-ES-valencia' },
    undefined,
    'ca-ES-valencia',
  ],
  ['garbage ignored', undefined, ['', '*', 'en-', 'i-klingon', null, 'fr'], ['en', 'fr'], undefined, undefined, undefined, 'fr'],
  ['custom systemValue', 'auto', ['es'], ['en', 'es'], undefined, undefined, 'auto', 'es'],
  // extras
  ['alias to unavailable value is ignored', undefined, ['ca-valencia'], ['en', 'ca-ES'], undefined, { 'ca-valencia': 'ca-ES-valencia' }, undefined, 'ca-ES'],
  ['saved compared normalized, returned verbatim', 'ZH_cn', [], ['en', 'zh-CN'], undefined, undefined, undefined, 'zh-CN'],
  ['zh-Hant matches zh-TW', undefined, ['zh-Hant'], ['zh-CN', 'zh-TW'], undefined, undefined, undefined, 'zh-TW'],
  ['traditional not bare zh', undefined, ['zh-TW'], ['en', 'zh'], undefined, undefined, undefined, 'en'],
  ['script on one side only matches', undefined, ['sr-Latn'], ['en', 'sr'], undefined, undefined, undefined, 'sr'],
  ['undefined entry ignored', null, [undefined, 'de'], ['en', 'de'], undefined, undefined, undefined, 'de'],
  ['empty available returns fallback', undefined, ['de'], [], undefined, undefined, undefined, 'en'],
]

export function optsOf(row: PickRow) {
  const [, saved, preferences, available, fallback, aliases, systemValue] = row
  return {
    saved,
    preferences,
    available,
    ...(fallback !== undefined ? { fallback } : {}),
    ...(aliases !== undefined ? { aliases } : {}),
    ...(systemValue !== undefined ? { systemValue } : {}),
  }
}
