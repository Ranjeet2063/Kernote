import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { IconComponent } from './icon';
import { POPOVER_EXIT_MS, exitDelay } from './motion';

export interface SelectOption {
  value: string;
  label: string;
}

let nextSelectId = 0;

/**
 * Material-styled select. The option list uses the native Popover API so it is
 * rendered in the top layer and never clipped by dialog scroll containers or
 * transformed ancestors.
 */
@Component({
  selector: 'app-select-field',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <button
      #trigger
      type="button"
      [id]="controlId()"
      class="field select-trigger flex items-center justify-between gap-2 text-left"
      [disabled]="disabled()"
      [attr.aria-label]="ariaLabel() || null"
      aria-haspopup="listbox"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="menuId"
      (click)="toggle()"
      (keydown)="onTriggerKeydown($event)"
    >
      <span class="min-w-0 flex-1 truncate" [class.text-on-surface-variant]="!selectedOption()">
        {{ selectedOption()?.label ?? placeholder() }}
      </span>
      <app-icon
        name="chevron-down"
        class="size-4 shrink-0 text-on-surface-variant transition-transform duration-200"
        [class.rotate-180]="open()"
      />
    </button>

    <div
      #panel
      popover="manual"
      class="select-menu"
      [class.menu-closing]="closing()"
      role="listbox"
      [id]="menuId"
      [attr.aria-label]="ariaLabel() || null"
      (keydown)="onMenuKeydown($event)"
    >
      @for (option of options(); track option.value; let i = $index) {
        <button
          type="button"
          role="option"
          class="select-option"
          [class.select-option-active]="i === activeIndex()"
          [class.select-option-selected]="option.value === value()"
          [attr.aria-selected]="option.value === value()"
          tabindex="-1"
          (click)="choose(option.value)"
          (mouseenter)="activeIndex.set(i)"
        >
          <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
          @if (option.value === value()) {
            <app-icon name="check" class="size-4 shrink-0" />
          }
        </button>
      }
    </div>
  `,
})
export class SelectFieldComponent implements OnDestroy {
  readonly options = input.required<readonly SelectOption[]>();
  readonly value = input<string>('');
  readonly placeholder = input<string>('');
  readonly disabled = input(false);
  readonly ariaLabel = input<string>('');
  readonly controlId = input<string>('');
  readonly valueChange = output<string>();

  protected readonly menuId = `kernote-select-${++nextSelectId}`;
  protected readonly open = signal(false);
  protected readonly closing = signal(false);
  protected readonly activeIndex = signal(-1);

  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel =
    viewChild<ElementRef<HTMLElement & { showPopover?: () => void; hidePopover?: () => void }>>(
      'panel',
    );
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly selectedOption = computed(
    () => this.options().find((option) => option.value === this.value()) ?? null,
  );

  ngOnDestroy(): void {
    if (this.openTimer !== null) clearTimeout(this.openTimer);
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.hidePanel();
  }

  protected toggle(): void {
    if (this.disabled()) return;
    if (this.open()) this.closeMenu(false);
    else this.openMenu();
  }

  protected choose(value: string): void {
    if (value !== this.value()) this.valueChange.emit(value);
    this.closeMenu(true);
  }

  protected onTriggerKeydown(event: KeyboardEvent): void {
    if (this.disabled()) return;
    if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu(true);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.open()) this.openMenu();
    }
  }

  protected onMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu(true);
      return;
    }
    const count = this.options().length;
    if (count === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = (this.activeIndex() + delta + count) % count;
      this.focusOption(next);
    } else if (event.key === 'Home') {
      event.preventDefault();
      this.focusOption(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      this.focusOption(count - 1);
    }
  }

  @HostListener('document:pointerdown', ['$event'])
  protected onDocumentPointerDown(event: PointerEvent): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (!target) return;
    if (this.trigger()?.nativeElement.contains(target)) return;
    if (this.panel()?.nativeElement.contains(target)) return;
    this.closeMenu(false);
  }

  @HostListener('window:resize')
  @HostListener('window:scroll')
  protected onViewportChange(): void {
    if (this.open()) this.closeMenu(false);
  }

  private openMenu(): void {
    if (this.disabled() || this.open()) return;
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.closing.set(false);
    const selected = this.options().findIndex((option) => option.value === this.value());
    this.activeIndex.set(selected >= 0 ? selected : 0);
    this.open.set(true);
    if (this.openTimer !== null) clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => {
      this.openTimer = null;
      const panel = this.panel()?.nativeElement;
      if (!panel) return;
      if (typeof panel.showPopover === 'function') {
        try {
          if (!panel.matches(':popover-open')) panel.showPopover();
        } catch {
          panel.dataset['open'] = 'true';
        }
      } else {
        panel.dataset['open'] = 'true';
      }
      this.positionMenu();
      this.focusOption(this.activeIndex());
    }, 0);
  }

  private closeMenu(focusTrigger: boolean): void {
    if (this.openTimer !== null) {
      clearTimeout(this.openTimer);
      this.openTimer = null;
    }
    if (!this.open()) {
      if (focusTrigger) this.trigger()?.nativeElement.focus();
      return;
    }
    this.open.set(false);
    this.closing.set(true);
    if (focusTrigger) this.trigger()?.nativeElement.focus();
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    const delay = exitDelay(POPOVER_EXIT_MS);
    if (delay === 0) {
      this.finishClose();
    } else {
      this.closeTimer = setTimeout(() => {
        this.closeTimer = null;
        this.hidePanel();
        this.closing.set(false);
      }, delay);
    }
  }

  private finishClose(): void {
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.hidePanel();
    this.closing.set(false);
  }

  private hidePanel(): void {
    const panel = this.panel()?.nativeElement;
    if (!panel) return;
    if (typeof panel.hidePopover === 'function') {
      try {
        if (panel.matches(':popover-open')) panel.hidePopover();
      } catch {
        // Ignore browsers without popover state APIs.
      }
    }
    delete panel.dataset['open'];
  }

  private positionMenu(): void {
    const trigger = this.trigger()?.nativeElement;
    const panel = this.panel()?.nativeElement;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 8;
    const width = Math.min(
      Math.max(rect.width, 180),
      Math.max(160, window.innerWidth - viewportPadding * 2),
    );
    panel.style.width = `${width}px`;
    const height = panel.getBoundingClientRect().height;
    const left = Math.min(
      Math.max(viewportPadding, rect.left),
      Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= height + viewportPadding
        ? rect.bottom + 4
        : Math.max(viewportPadding, rect.top - height - 4);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  private focusOption(index: number): void {
    const options = this.options();
    if (options.length === 0) return;
    const bounded = Math.min(Math.max(0, index), options.length - 1);
    this.activeIndex.set(bounded);
    const panel = this.panel()?.nativeElement;
    panel?.querySelectorAll<HTMLElement>('.select-option')[bounded]?.focus({ preventScroll: true });
  }
}
