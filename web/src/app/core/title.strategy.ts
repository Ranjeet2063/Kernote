import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

import { I18nService, type MessageKey } from './i18n.service';

/**
 * Route `title` values are dictionary keys (for example `titles.notes`), so
 * browser tab titles stay inside the JSON language dictionary.
 */
@Injectable({ providedIn: 'root' })
export class KernoteTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(I18nService);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot);
    this.title.setTitle(key ? this.i18n.t(key as MessageKey) : this.i18n.t('titles.default'));
  }
}
