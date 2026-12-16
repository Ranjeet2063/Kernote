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
  template: `
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <span class="label-chip" [attr.data-label-color]="value()">#{{ label() }}</span>
      <div
        class="flex flex-wrap items-center gap-0.5"
        role="group"
        [attr.aria-label]="i18n.t('labels.colorAria', { label: label() })"
      >
        <button
          type="button"
          class="label-color-option"
          [class.label-color-option-selected]="!value()"
          [attr.aria-label]="i18n.t('labels.colorDefault')"
          [attr.aria-pressed]="!value()"
          [title]="i18n.t('labels.colorDefault')"
          (click)="choose(null)"
        >
          <span
            class="flex size-4 items-center justify-center rounded-full border border-outline-variant text-on-surface-variant"
          >
            <app-icon name="close" class="size-2.5" />
          </span>
        </button>
        @for (color of colors; track color) {
          <button
            type="button"
            class="label-color-option"
            [class.label-color-option-selected]="value() === color"
            [attr.aria-label]="labelFor(color)"
            [attr.aria-pressed]="value() === color"
            [title]="labelFor(color)"
            (click)="choose(color)"
          >
            <span
              class="label-color-swatch size-4 rounded-full"
              [attr.data-label-color]="color"
            ></span>
          </button>
        }
      </div>
    </div>
  `,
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
