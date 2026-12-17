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
import { observeViewport, positionPopover } from './popover-position';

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
  templateUrl: './select-field.html',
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
  private stopObservingViewport: (() => void) | null = null;
  private repositionFrame: number | null = null;
  private repositionTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly selectedOption = computed(
    () => this.options().find((option) => option.value === this.value()) ?? null,
  );

  constructor() {
    this.stopObservingViewport = observeViewport(() => {
      if (this.open()) this.schedulePosition();
    });
  }

  ngOnDestroy(): void {
    if (this.openTimer !== null) clearTimeout(this.openTimer);
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    if (this.repositionFrame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.repositionFrame);
    }
    if (this.repositionTimer !== null) clearTimeout(this.repositionTimer);
    this.stopObservingViewport?.();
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
    positionPopover(panel, trigger, {
      width: rect.width,
      minWidth: 180,
      maxHeight: 20 * 16,
    });
  }

  private schedulePosition(): void {
    if (this.repositionFrame !== null || this.repositionTimer !== null) return;
    const run = () => {
      this.repositionFrame = null;
      this.repositionTimer = null;
      if (this.open()) this.positionMenu();
    };
    if (typeof requestAnimationFrame === 'function') {
      this.repositionFrame = requestAnimationFrame(run);
    } else {
      this.repositionTimer = setTimeout(run, 0);
    }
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
