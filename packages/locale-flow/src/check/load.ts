import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Catalog, LocaleFormat, LocaleProblem } from './types'

type Catalogs = Record<string, Record<string, Catalog>>
export interface ReadResult { format: LocaleFormat; catalogs: Catalogs; problems: LocaleProblem[] }

async function listDir(dir: string) {
  return readdir(dir, { withFileTypes: true })
}

async function jsonFilesIn(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for (const e of await listDir(dir)) {
    if (e.isDirectory()) out.push(...(await jsonFilesIn(join(dir, e.name), `${prefix}${e.name}/`)))
    else if (e.name.endsWith('.json')) out.push(`${prefix}${e.name}`)
  }
  return out.sort()
}

async function detect(dir: string): Promise<LocaleFormat> {
  const entries = await listDir(dir)
  const folders = entries.filter((e) => e.isDirectory())
  const hasMessages = await Promise.all(folders.map(async (f) => (await listDir(join(dir, f.name))).some((e) => e.isFile() && e.name === 'messages.json')))
  if (hasMessages.some(Boolean)) return 'chrome'
  const hasJson = await Promise.all(folders.map(async (f) => (await jsonFilesIn(join(dir, f.name))).length > 0))
  if (hasJson.some(Boolean)) return 'namespaced'
  return 'json'
}

async function readJson(path: string, locale: string, file: string, problems: LocaleProblem[]): Promise<Catalog | undefined> {
  try {
    const data: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^﻿/, ''))
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('top level must be an object')
    return data as Catalog
  } catch (e) {
    problems.push({
      severity: 'error', code: 'unreadable-file', locale, file,
      message: `cannot read ${file}: ${e instanceof Error ? e.message : String(e)}`,
    })
    return undefined
  }
}

export async function readCatalogs(dir: string, format?: LocaleFormat): Promise<ReadResult> {
  const problems: LocaleProblem[] = []
  const catalogs: Catalogs = {}
  let fmt: LocaleFormat = format ?? 'json'
  try {
    if (!format) fmt = await detect(dir)
    if (fmt === 'json') {
      for (const e of await listDir(dir)) {
        if (!e.isFile() || !e.name.endsWith('.json')) continue
        const locale = e.name.slice(0, -5)
        const cat = await readJson(join(dir, e.name), locale, e.name, problems)
        if (cat) catalogs[locale] = { '': cat }
      }
    } else {
      for (const e of await listDir(dir)) {
        if (!e.isDirectory()) continue
        const locale = e.name
        const files = fmt === 'chrome' ? ['messages.json'] : await jsonFilesIn(join(dir, locale))
        const byFile: Record<string, Catalog> = {}
        for (const f of files) {
          let cat: Catalog | undefined
          try {
            cat = await readJson(join(dir, locale, f), locale, f, problems)
          } catch { /* handled in readJson */ }
          if (cat) byFile[fmt === 'chrome' ? '' : f] = cat
        }
        if (Object.keys(byFile).length > 0) catalogs[locale] = byFile
      }
    }
  } catch (e) {
    problems.push({
      severity: 'error', code: 'unreadable-file', locale: '', file: dir,
      message: `cannot read directory ${dir}: ${e instanceof Error ? e.message : String(e)}`,
    })
  }
  return { format: fmt, catalogs, problems }
}
