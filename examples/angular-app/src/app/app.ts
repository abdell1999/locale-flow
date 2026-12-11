import { Component } from '@angular/core'
import { TranslatePipe } from '@ngx-translate/core'
import { injectLocale } from 'locale-flow/angular'

@Component({
  selector: 'app-root',
  imports: [TranslatePipe],
  templateUrl: './app.html',
})
export class App {
  protected readonly l = injectLocale()
  /** The store's default `systemValue`: follow the browser's language. */
  protected readonly system = 'system'

  protected choose(event: Event) {
    this.l.setLocale((event.target as HTMLSelectElement).value)
  }
}
