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

import { ItemEditorService } from './core/editor.service';
import { I18nService } from './core/i18n.service';
import { KernoStore } from './core/kerno-store';
import { SearchService } from './core/search.service';
import { NotificationsPanelComponent } from './features/notifications/notifications-panel';
import { ItemEditorComponent } from './features/notes/item-editor';
import { IconComponent } from './ui/icon';

/**
 * App shell: Keep/Material-style top app bar with global search, permanent
 * navigation drawer on desktop, 5-tab navigation bar on mobile, a global
 * extended FAB for creating notes, plus notification and editor overlays.
 * Sync state is intentionally not shown here; it lives in Settings.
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
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(KernoStore);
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

  /** The Keep-style "New note" FAB belongs on note lists, not Settings or Rules. */
  protected readonly showFab = computed(() => {
    const path = this.currentUrl().split('?')[0];
    return path === '/' || path === '/notes' || path === '/due' || path === '/labels';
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
