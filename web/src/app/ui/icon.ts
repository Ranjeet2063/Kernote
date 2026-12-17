import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName =
  | 'note'
  | 'calendar'
  | 'tag'
  | 'bolt'
  | 'bell'
  | 'sync'
  | 'plus'
  | 'check'
  | 'pin'
  | 'archive'
  | 'trash'
  | 'close'
  | 'clock'
  | 'repeat'
  | 'search'
  | 'chevron-down'
  | 'inbox'
  | 'checklist'
  | 'edit'
  | 'alert'
  | 'settings'
  | 'download'
  | 'palette'
  | 'globe'
  | 'storage'
  | 'info'
  | 'back'
  | 'sun'
  | 'moon'
  | 'contrast'
  | 'user'
  | 'mail'
  | 'logout'
  | 'eye'
  | 'eye-off';

/**
 * Inline rounded stroke icon set in a Material-like 24px grid. Sizing comes
 * from host classes, for example `<app-icon name="bell" class="size-5" />`.
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icon.html',
  styles: `
    :host {
      display: inline-flex;
      flex-shrink: 0;
    }
    svg {
      width: 100%;
      height: 100%;
    }
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
}
