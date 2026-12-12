#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { checkLocales } from './check'
import type { LocaleFormat, LocaleProblem } from './check'

const USAGE =
  'Usage: locale-flow check <dir> --base <code> [--format json|namespaced|chrome] [--allow-extra] [--plurals] [--vue-syntax] [--untranslated] [--default-locale <code>] [--ignore-locale <code>]... [--brace-placeholders]'

function usageError(message?: string): number {
  if (message) console.error(message)
  console.error(USAGE)
  return 2
}

function line(p: LocaleProblem): string {
  const file = p.file ? `${p.file} ` : ''
  const key = p.key ? `${p.key}: ` : ''
  return `  ${p.severity} ${file}${key}${p.message}`
}

async function main(argv: string[]): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        base: { type: 'string' },
        format: { type: 'string' },
        'allow-extra': { type: 'boolean' },
        plurals: { type: 'boolean' },
        'vue-syntax': { type: 'boolean' },
        untranslated: { type: 'boolean' },
        'default-locale': { type: 'string' },
        'ignore-locale': { type: 'string', multiple: true },
        'brace-placeholders': { type: 'boolean' },
      },
    })
  } catch (e) {
    return usageError(e instanceof Error ? e.message : String(e))
  }
  const [command, dir] = parsed.positionals
  const v = parsed.values
  if (command !== 'check') return usageError(command ? `Unknown command: ${command}` : undefined)
  if (!dir) return usageError('Missing <dir>')
  if (!v.base) return usageError('Missing --base')
  if (v.format !== undefined && !['json', 'namespaced', 'chrome'].includes(v.format)) {
    return usageError(`Unknown --format: ${v.format}`)
  }

  const result = await checkLocales({
    dir,
    base: v.base,
    format: v.format as LocaleFormat | undefined,
    allowExtraKeys: v['allow-extra'],
    plurals: v.plurals,
    vueSyntax: v['vue-syntax'],
    untranslated: v.untranslated,
    defaultLocale: v['default-locale'],
    ignoreLocales: v['ignore-locale'],
    bracePlaceholders: v['brace-placeholders'],
  })

  const byLocale = new Map<string, LocaleProblem[]>()
  for (const p of result.problems) {
    const list = byLocale.get(p.locale) ?? []
    list.push(p)
    byLocale.set(p.locale, list)
  }
  for (const [locale, list] of byLocale) {
    console.log(locale)
    for (const p of list) console.log(line(p))
  }
  console.log(`${result.errors} errors, ${result.warnings} warnings`)
  return result.errors > 0 ? 1 : 0
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code },
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = 1
  },
)
