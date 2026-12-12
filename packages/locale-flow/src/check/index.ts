import { readCatalogs } from './load'
import { checkCatalogs, isIgnoredLocale, sortProblems } from './rules'
import type { CheckOptions, LocaleFormat, LocaleProblem } from './types'

export { checkCatalogs } from './rules'
export { readCatalogs } from './load'
export { CHROME_LOCALES } from './chrome-locales'
export type { Catalog, CheckOptions, LocaleFormat, LocaleProblem, ProblemCode } from './types'

export async function checkLocales(
  options: CheckOptions & { dir: string; format?: LocaleFormat },
): Promise<{ problems: LocaleProblem[]; errors: number; warnings: number }> {
  const { dir, format, ...check } = options
  const read = await readCatalogs(dir, format)
  const problems = sortProblems([...read.problems.filter((p) => !isIgnoredLocale(p.locale, check)), ...checkCatalogs(read.catalogs, read.format, check)])
  return {
    problems,
    errors: problems.filter((p) => p.severity === 'error').length,
    warnings: problems.filter((p) => p.severity === 'warning').length,
  }
}

function describeProblem(p: LocaleProblem, withCode: boolean): string {
  const where = p.file ? `${p.locale}/${p.file}` : p.locale
  const key = p.key ? ` ${p.key}` : ''
  return `${where}${key}: ${p.message}${withCode ? ` (${p.code})` : ''}`
}

/** Test helper: throws listing every error, warns for warnings, resolves when clean. */
export async function expectLocales(
  options: CheckOptions & { dir: string; format?: LocaleFormat },
): Promise<void> {
  const result = await checkLocales(options)
  for (const p of result.problems) {
    if (p.severity === 'warning') console.warn(describeProblem(p, true))
  }
  if (result.errors > 0) {
    const lines = result.problems.filter((p) => p.severity === 'error').map((p) => describeProblem(p, true))
    throw new Error(`locale-flow: ${result.errors} error(s) in ${options.dir}\n${lines.map((l) => `  ${l}`).join('\n')}`)
  }
}
