import { readCatalogs } from './load'
import { checkCatalogs, sortProblems } from './rules'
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
  const problems = sortProblems([...read.problems, ...checkCatalogs(read.catalogs, read.format, check)])
  return {
    problems,
    errors: problems.filter((p) => p.severity === 'error').length,
    warnings: problems.filter((p) => p.severity === 'warning').length,
  }
}
