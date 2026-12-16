import { Injectable, signal } from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'kerno.theme';
const THEME_COLORS = {
  light: '#f4f6f2',
  dark: '#0f130f',
};

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/**
 * Automatic light/dark theme with an optional per-device override. The default
 * `system` setting writes no `data-theme` attribute, so CSS `light-dark()`
 * follows `prefers-color-scheme`. A tiny inline script in `index.html` applies
 * an explicit override before first paint to avoid a flash.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly _preference = signal<ThemePreference>(this.readPreference());
  readonly preference = this._preference.asReadonly();

  private readonly darkQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  constructor() {
    this.apply(this._preference());
    if (this.darkQuery?.addEventListener) {
      this.darkQuery.addEventListener('change', this.onSystemSchemeChange);
    }
  }

  setPreference(value: ThemePreference): void {
    this._preference.set(value);
    try {
      if (value === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Private mode or disabled storage: the preference still applies for this session.
    }
    this.apply(value);
  }

  private readPreference(): ThemePreference {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return isThemePreference(stored) ? stored : 'system';
    } catch {
      return 'system';
    }
  }

  private apply(value: ThemePreference): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (value === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', value);
    this.updateMetaThemeColor();
  }

  private readonly onSystemSchemeChange = (): void => {
    this.updateMetaThemeColor();
  };

  private updateMetaThemeColor(): void {
    if (typeof document === 'undefined') return;
    const preference = this._preference();
    const dark =
      preference === 'dark' || (preference === 'system' && Boolean(this.darkQuery?.matches));
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? THEME_COLORS.dark : THEME_COLORS.light);
  }
}
