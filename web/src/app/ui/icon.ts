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
  | 'alert';

/**
 * Small inline stroke icon set. Sizing comes from the host element classes
 * (for example `<app-icon name="bell" class="size-5" />`).
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      @switch (name()) {
        @case ('note') {
          <path d="M6 3h9l4 4v14H6z" />
          <path d="M15 3v4h4M9 12h7M9 16h5" />
        }
        @case ('calendar') {
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M8 3v4M16 3v4M3 10h18" />
        }
        @case ('tag') {
          <path d="M20.6 13.4 12.4 21.6a2 2 0 0 1-2.8 0L3 15V3h12l5.6 5.6a2 2 0 0 1 0 2.8Z" />
          <circle cx="8" cy="8" r="1.2" />
        }
        @case ('bolt') {
          <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
        }
        @case ('bell') {
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        }
        @case ('sync') {
          <path d="M20 7h-5V2" />
          <path d="M4 17h5v5" />
          <path d="M5.3 9A7.5 7.5 0 0 1 18 6l2 1M18.7 15A7.5 7.5 0 0 1 6 18l-2-1" />
        }
        @case ('plus') {
          <path d="M12 5v14M5 12h14" />
        }
        @case ('check') {
          <path d="m4.5 12.5 5 5 10-11" />
        }
        @case ('pin') {
          <path d="M12 17v5" />
          <path
            d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
          />
        }
        @case ('archive') {
          <rect x="3" y="3" width="18" height="5" rx="1" />
          <path d="M5 8v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" />
        }
        @case ('trash') {
          <path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6" />
        }
        @case ('close') {
          <path d="M6 6l12 12M18 6 6 18" />
        }
        @case ('clock') {
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        }
        @case ('repeat') {
          <path d="m17 2 4 4-4 4" />
          <path d="M3 11V9a3 3 0 0 1 3-3h15" />
          <path d="m7 22-4-4 4-4" />
          <path d="M21 13v2a3 3 0 0 1-3 3H3" />
        }
        @case ('search') {
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        }
        @case ('chevron-down') {
          <path d="m6 9 6 6 6-6" />
        }
        @case ('inbox') {
          <path d="M3 13h5l2 3h4l2-3h5" />
          <path d="M5 5h14l2 8v6H3v-6z" />
        }
        @case ('checklist') {
          <path d="m3 7 2 2 4-4M3 17l2 2 4-4M13 7h8M13 17h8" />
        }
        @case ('edit') {
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" />
        }
        @case ('alert') {
          <path d="M12 3 2 21h20z" />
          <path d="M12 9v5M12 17.5v.5" />
        }
      }
    </svg>
  `,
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
