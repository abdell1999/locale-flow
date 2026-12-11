import { provideHttpClient } from '@angular/common/http'
import {
  inject, provideAppInitializer, provideBrowserGlobalErrorListeners, type ApplicationConfig,
} from '@angular/core'
import { provideTranslateService, TranslateService } from '@ngx-translate/core'
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader'
import { localStorageStorage } from 'locale-flow'
import { injectLocale, provideLocaleFlow } from 'locale-flow/angular'
import { firstValueFrom, skip } from 'rxjs'

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(),
    provideTranslateService({
      loader: provideTranslateHttpLoader({ prefix: '/i18n/', suffix: '.json' }),
      fallbackLang: 'en',
    }),
    provideLocaleFlow({
      available: ['en', 'es', 'ar'],
      storage: localStorageStorage('angular-demo:locale'),
    }),
    // Links locale-flow to ngx-translate. Waits for the saved choice and its translations,
    // so the first render is already in the right language.
    provideAppInitializer(async () => {
      const translate = inject(TranslateService)
      const l = injectLocale()
      await l.store.ready
      const first = firstValueFrom(translate.use(l.locale()))
      l.locale$.pipe(skip(1)).subscribe((locale) => translate.use(locale))
      await first
    }),
  ],
}
