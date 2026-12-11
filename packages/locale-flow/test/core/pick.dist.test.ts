// Runs against the built bundle (the `test` script builds first), so bundling
// cannot silently break the `toString` that pickLocaleScript relies on.
import { describe, expect, it } from 'vitest'
// @ts-ignore built output, may not exist during typecheck
import { pickLocale, pickLocaleScript } from '../../dist/index.js'
import { optsOf, pickRows } from './pick.cases'

describe('pickLocaleScript from dist', () => {
  it.each(pickRows)('%s', (...row) => {
    const { saved, preferences, ...rest } = optsOf(row)
    const fn = new Function('return ' + pickLocaleScript(rest))() as (s: unknown, p: unknown) => string
    expect(fn(saved, preferences)).toBe(row[7])
    expect(pickLocale(optsOf(row))).toBe(row[7])
  })
})
