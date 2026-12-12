import {
  createContext, createElement, useContext, useMemo, useSyncExternalStore,
  type ReactElement, type ReactNode,
} from 'react'
import type { LocaleStore } from '../core/store'
import { localeOptions } from '../core/options'

export interface UseLocale {
  locale: string
  preference: string
  /** The value meaning "follow the system", for pickers. */
  systemValue: string
  /** See `LocaleStore.setLocale`: resolves when the write has finished, never rejects. */
  setLocale(value: string): Promise<void>
  options: { code: string; name: string }[]
}

const Context = createContext<LocaleStore | null>(null)

/** Makes `store` available to `useLocale()` in the tree below. */
export function LocaleProvider(props: { store: LocaleStore; children?: ReactNode }): ReactElement {
  return createElement(Context.Provider, { value: props.store }, props.children)
}

/**
 * Current locale and preference, re-rendering when they change. Uses `store` when given,
 * otherwise the nearest `<LocaleProvider>`. To drive i18next, pass `onChange` to the store.
 * For client-rendered apps: on a server render the store has no browser preferences, so its
 * state can differ from the client's and cause a hydration mismatch.
 */
export function useLocale(store?: LocaleStore): UseLocale {
  const fromContext = useContext(Context)
  const target = store ?? fromContext
  if (!target) throw new Error('locale-flow: useLocale() needs a store argument or a <LocaleProvider store={...}>')
  // Stable per store: subscribe/getState are the store's own functions, never recreated here.
  const state = useSyncExternalStore(target.subscribe, target.getState, target.getState)
  const options = useMemo(() => localeOptions(target.available), [target])
  return useMemo(
    () => ({
      locale: state.locale,
      preference: state.preference,
      systemValue: target.systemValue,
      setLocale: target.setLocale,
      options,
    }),
    [state, target, options],
  )
}
