import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLocaleStore } from '../../src/core/store'
import { memoryStorage } from '../../src/core/storage'
import { LocaleProvider, useLocale } from '../../src/react'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const make = (extra: Record<string, unknown> = {}) =>
  createLocaleStore({
    available: ['en', 'es'],
    documentLang: false,
    preferences: () => ['en'],
    storage: memoryStorage<string>(),
    ...extra,
  })

function Show({ store }: { store?: ReturnType<typeof make> }) {
  const { locale, preference, options, setLocale } = useLocale(store)
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="pref">{preference}</span>
      <span data-testid="opts">{options.map((o) => o.code).join(',')}</span>
      <button onClick={() => setLocale('es')}>es</button>
    </div>
  )
}

describe('react adapter', () => {
  it('renders the locale from the provider store and re-renders after setLocale', async () => {
    const store = make()
    render(<LocaleProvider store={store}><Show /></LocaleProvider>)
    expect(screen.getByTestId('locale').textContent).toBe('en')
    expect(screen.getByTestId('opts').textContent).toBe('en,es')
    await act(async () => {
      store.setLocale('es')
    })
    expect(screen.getByTestId('locale').textContent).toBe('es')
    expect(screen.getByTestId('pref').textContent).toBe('es')
  })

  it('works with a store argument and no provider; the returned setLocale updates the UI', async () => {
    const store = make()
    render(<Show store={store} />)
    await act(async () => {
      screen.getByText('es').click()
    })
    expect(screen.getByTestId('locale').textContent).toBe('es')
  })

  it('re-renders after an external storage change', async () => {
    let push: ((v: string | null) => void) | undefined
    const storage = {
      get: () => Promise.resolve(null),
      set: () => {},
      watch(l: (v: string | null) => void) {
        push = l
        return () => {}
      },
    }
    const store = make({ storage })
    render(<Show store={store} />)
    await act(async () => {
      await store.ready
    })
    await act(async () => {
      push!('es')
    })
    expect(screen.getByTestId('locale').textContent).toBe('es')
  })

  it('calls onChange passed to the store with the new state', async () => {
    const onChange = vi.fn()
    const store = make({ onChange })
    render(<LocaleProvider store={store}><Show /></LocaleProvider>)
    await act(async () => {
      store.setLocale('es')
    })
    expect(onChange).toHaveBeenCalledWith({ locale: 'es', preference: 'es' })
  })

  it('returns a stable setLocale and options across renders', async () => {
    const store = make()
    const seen: unknown[] = []
    function Probe() {
      const r = useLocale(store)
      seen.push(r.setLocale, r.options)
      return null
    }
    render(<Probe />)
    await act(async () => {
      store.setLocale('es')
    })
    expect(seen.length).toBeGreaterThanOrEqual(4)
    expect(seen[2]).toBe(seen[0])
    expect(seen[3]).toBe(seen[1])
  })

  it('throws a clear error with neither argument nor provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Show />)).toThrow(
      'locale-flow: useLocale() needs a store argument or a <LocaleProvider store={...}>',
    )
  })
})

describe('fix wave: react', () => {
  it('useLocale exposes systemValue', () => {
    const store = make({ systemValue: 'auto' })
    let seen: string | undefined
    function Probe() {
      seen = useLocale(store).systemValue
      return null
    }
    render(<Probe />)
    expect(seen).toBe('auto')
  })
})
