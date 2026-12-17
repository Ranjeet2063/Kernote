import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';

import type { LabelColor } from '../core/api.models';
import { I18nService, type MessageKey } from '../core/i18n.service';
import { LABEL_COLORS } from '../core/item-utils';
import { IconComponent } from './icon';

/** Colored label badge with an inline palette picker. */
@Component({
  selector: 'app-label-color-picker',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  templateUrl: './label-color-picker.html',
})
export class LabelColorPickerComponent {
  protected readonly i18n = inject(I18nService);
  protected readonly colors = LABEL_COLORS;

  readonly label = input.required<string>();
  readonly value = input<LabelColor | null>(null);
  readonly valueChange = output<LabelColor | null>();

  protected labelFor(color: LabelColor): string {
    return this.i18n.t(`labelColor.${color}` as MessageKey);
  }

  protected choose(color: LabelColor | null): void {
    if (color !== this.value()) this.valueChange.emit(color);
  }
}
