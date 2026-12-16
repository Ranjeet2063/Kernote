import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';

import { AuthService } from './core/auth.service';
import { ItemEditorService } from './core/editor.service';
import { I18nService } from './core/i18n.service';
import { KernoteStore } from './core/kernote-store';
import { SearchService } from './core/search.service';
import { AuthDialogComponent } from './features/auth/auth-dialog';
import { NotificationsPanelComponent } from './features/notifications/notifications-panel';
import { ItemEditorComponent } from './features/notes/item-editor';
import { IconComponent } from './ui/icon';

/**
 * App shell: slim Keep/Material top app bar (brand, centered navigation tabs,
 * notifications + account), floating search dock and "New note" FAB on
 * desktop, 5-tab navigation bar on mobile, plus auth, notification and editor
 * overlays. Sync state lives only in Settings.
 */
@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    IconComponent,
    ItemEditorComponent,
    NotificationsPanelComponent,
    AuthDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(KernoteStore);
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  protected readonly editor = inject(ItemEditorService);
  protected readonly search = inject(SearchService);
  private readonly router = inject(Router);
  private readonly mobileSearchInput = viewChild<ElementRef<HTMLInputElement>>('mobileSearchInput');

  protected readonly notificationsOpen = signal(false);
  protected readonly searchOpen = signal(false);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** The Keep-style "New note" FAB belongs on note lists, not Rules or Settings. */
  protected readonly showFab = computed(() => {
    const path = this.currentUrl().split('?')[0];
    return path === '/' || path === '/notes' || path === '/due' || path === '/labels';
  });

  protected readonly accountName = computed(() => {
    const user = this.auth.user();
    return user ? user.name?.trim() || user.email : '';
  });

  protected readonly accountInitials = computed(() => {
    const user = this.auth.user();
    if (!user) return '';
    const source = (user.name?.trim() || user.email).trim();
    const parts = source.split(/\s+/).filter(Boolean);
    return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : source.slice(0, 2)).toUpperCase();
  });

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.search.setQuery(value);
    if (value && !this.router.url.startsWith('/notes')) {
      void this.router.navigate(['/notes']);
    }
  }

  protected openSearch(): void {
    this.searchOpen.set(true);
    setTimeout(() => this.mobileSearchInput()?.nativeElement.focus(), 0);
  }

  protected closeSearch(): void {
    this.searchOpen.set(false);
    this.search.clear();
  }
}
