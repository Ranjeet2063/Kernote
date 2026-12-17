import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
  output,
  signal,
} from '@angular/core';

import { I18nService } from '../../core/i18n.service';
import { KernoteStore } from '../../core/kernote-store';
import { IconComponent } from '../../ui/icon';
import { SHEET_EXIT_MS, exitDelay } from '../../ui/motion';

/** Material side-sheet with notification history and read-state toggles. */
@Component({
  selector: 'app-notifications-panel',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notifications-panel.html',
})
export class NotificationsPanelComponent implements OnInit, OnDestroy {
  protected readonly store = inject(KernoteStore);
  protected readonly i18n = inject(I18nService);
  readonly closed = output<void>();

  protected readonly closing = signal(false);
  private previousBodyOverflow: string | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    if (typeof document !== 'undefined') {
      this.previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
  }

  ngOnDestroy(): void {
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    if (typeof document !== 'undefined' && this.previousBodyOverflow !== null) {
      document.body.style.overflow = this.previousBodyOverflow;
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close();
  }

  protected close(): void {
    if (this.closing()) return;
    this.closing.set(true);
    const action = () => this.closed.emit();
    const delay = exitDelay(SHEET_EXIT_MS);
    if (delay === 0) {
      action();
      return;
    }
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      action();
    }, delay);
  }

  protected formatTime(iso: string): string {
    return this.i18n.formatCompactDateTime(iso);
  }
}
