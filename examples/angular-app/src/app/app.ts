import { Component, computed, inject, signal } from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { Title } from '@angular/platform-browser'
import { TranslatePipe, TranslateService } from '@ngx-translate/core'
import { browserPreferences, isRtl, parseTag } from 'locale-flow'
import { injectLocale } from 'locale-flow/angular'

type TextSize = 'small' | 'medium' | 'large'

@Component({
  selector: 'app-root',
  imports: [TranslatePipe],
  templateUrl: './app.html',
})
export class App {
  protected readonly l = injectLocale()
  /** The value meaning "follow the browser's language" (the store's `systemValue`). */
  protected readonly system = this.l.systemValue

  /**
   * True when one of the browser's languages is one this app ships. When none is, "System"
   * means the fallback (English), not the browser's language.
   */
  protected readonly browserMatches = (() => {
    const shipped = new Set(this.l.options.map((o) => parseTag(o.code)?.language))
    return browserPreferences().some((p) => shipped.has(parseTag(p)?.language))
  })()
  protected readonly isRtl = isRtl

  /** Native name of the language in use, e.g. "Español". */
  protected readonly currentName = computed(
    () => this.l.options.find((o) => o.code === this.l.locale())?.name ?? this.l.locale(),
  )

  /** A language's name in the language in use ("Inglés" for `en` while in Spanish). */
  private readonly names = computed(() => {
    try {
      return new Intl.DisplayNames([this.l.locale()], { type: 'language' })
    } catch {
      return undefined
    }
  })

  protected localName(code: string, nativeName: string): string | undefined {
    const name = this.names()?.of(code)
    if (!name || name.toLocaleLowerCase() === nativeName.toLocaleLowerCase()) return undefined
    return name.charAt(0).toLocaleUpperCase(this.l.locale()) + name.slice(1)
  }

  // Reading settings stay on this page: they only drive the preview below.
  protected readonly sizes: TextSize[] = ['small', 'medium', 'large']
  protected readonly textSize = signal<TextSize>('medium')
  protected readonly showTimeLeft = signal(true)

  // Numbers are formatted for the locale in use (percent sign, digits, separators).
  private readonly numbers = computed(() => new Intl.NumberFormat(this.l.locale()))
  protected readonly chapter = computed(() => this.numbers().format(1))
  protected readonly minutes = computed(() => this.numbers().format(18))
  protected readonly progress = computed(() =>
    new Intl.NumberFormat(this.l.locale(), { style: 'percent' }).format(0.42),
  )

  constructor() {
    const title = inject(Title)
    inject(TranslateService)
      .stream('meta.title')
      .pipe(takeUntilDestroyed())
      .subscribe((text: string) => title.setTitle(text))
  }
}
