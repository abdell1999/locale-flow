import {
  DestroyRef, inject, InjectionToken, makeEnvironmentProviders, signal,
  type EnvironmentProviders, type Signal,
} from '@angular/core'
import { BehaviorSubject, type Observable } from 'rxjs'
import { createLocaleStore, type LocaleStore, type LocaleStoreOptions } from '../core/store'
import { localeOptions } from '../core/options'

export interface LocaleService {
  /** Entry of `available` in use. */
  locale: Signal<string>
  /** `systemValue` or the saved entry of `available`. */
  preference: Signal<string>
  /** The value meaning "follow the system", for pickers. */
  systemValue: string
  /** Current locale; emits the current value on subscribe, completes when the injector is destroyed. */
  locale$: Observable<string>
  /**
   * An entry of `available` or `systemValue`; otherwise throws `RangeError`. Resolves when the
   * write has finished; never rejects.
   */
  setLocale(value: string): Promise<void>
  /** Options for a language picker, each named in its own language. */
  options: { code: string; name: string }[]
  store: LocaleStore
}

export const LOCALE_FLOW = new InjectionToken<LocaleService>('locale-flow')

/**
 * Creates a locale store for this injector and provides it as `LOCALE_FLOW` / `injectLocale()`.
 * The store is destroyed with the injector. To wait for the saved value before the first
 * render, return `injectLocale().store.ready` from `provideAppInitializer`.
 */
export function provideLocaleFlow(options: LocaleStoreOptions): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: LOCALE_FLOW,
      useFactory: (): LocaleService => {
        const store = createLocaleStore(options)
        const initial = store.getState()
        const locale = signal(initial.locale)
        const preference = signal(initial.preference)
        const subject = new BehaviorSubject<string>(initial.locale)

        const unsubscribe = store.subscribe(() => {
          // Read fresh rather than trusting the argument.
          const state = store.getState()
          locale.set(state.locale)
          preference.set(state.preference)
          if (subject.value !== state.locale) subject.next(state.locale)
        })

        inject(DestroyRef).onDestroy(() => {
          unsubscribe()
          store.destroy()
          subject.complete()
        })

        return {
          locale: locale.asReadonly(),
          preference: preference.asReadonly(),
          systemValue: store.systemValue,
          locale$: subject.asObservable(),
          setLocale: store.setLocale,
          options: localeOptions(store.available),
          store,
        }
      },
    },
  ])
}

/** The `LocaleService` from `provideLocaleFlow()`. Call it in an injection context. */
export function injectLocale(): LocaleService {
  const service = inject(LOCALE_FLOW, { optional: true })
  if (!service) throw new Error('locale-flow: injectLocale() needs provideLocaleFlow() in the providers')
  return service
}
