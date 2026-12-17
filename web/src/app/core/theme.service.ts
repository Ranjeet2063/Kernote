import { Injectable, signal } from '@angular/core';

import type { AccentColor, ThemePreference } from './api.models';
import { readMigratedStorage } from './legacy-storage';

export type { AccentColor, ThemePreference };

const THEME_KEY = 'kernote.theme';
const LEGACY_THEME_KEY = 'kerno.theme';
const ACCENT_KEY = 'kernote.accent';
const LEGACY_ACCENT_KEY = 'kerno.accent';
const ACCENTS: readonly AccentColor[] = ['emerald', 'blue', 'violet', 'rose', 'amber'];
const THEME_COLORS: Record<AccentColor, { light: string; dark: string }> = {
  emerald: { light: '#f4f6f2', dark: '#0f130f' },
  blue: { light: '#eef4fb', dark: '#0b1119' },
  violet: { light: '#f4effb', dark: '#110e1a' },
  rose: { light: '#fbf0f3', dark: '#190e13' },
  amber: { light: '#faf3e9', dark: '#19130b' },
};

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

function isAccentColor(value: unknown): value is AccentColor {
  return typeof value === 'string' && (ACCENTS as readonly string[]).includes(value);
}

/**
 * Automatic light/dark theme plus accent palette. The default `system` theme
 * writes no `data-theme` attribute, so CSS `light-dark()` follows
 * `prefers-color-scheme`. Explicit overrides are stored per device and applied
 * before first paint by the inline script in `index.html`.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly _preference = signal<ThemePreference>(this.readTheme());
  readonly preference = this._preference.asReadonly();
  private readonly _accent = signal<AccentColor>(this.readAccent());
  readonly accent = this._accent.asReadonly();
  private readonly changeListeners = new Set<() => void>();

  private readonly darkQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  constructor() {
    this.applyTheme(this._preference());
    this.applyAccent(this._accent());
    if (this.darkQuery?.addEventListener) {
      this.darkQuery.addEventListener('change', this.onSystemSchemeChange);
    }
  }

  /** Subscribe to explicit user changes (not remote/synced applications). */
  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  setPreference(value: ThemePreference): void {
    this._preference.set(value);
    this.writeStoredTheme(value);
    this.applyTheme(value);
    this.notifyChange();
  }

  setAccent(value: AccentColor): void {
    this._accent.set(value);
    this.writeStoredAccent(value);
    this.applyAccent(value);
    this.notifyChange();
  }

  /** Apply settings received from the account without queueing another sync. */
  applySynced(preference: ThemePreference, accent: AccentColor): void {
    if (!isThemePreference(preference) || !isAccentColor(accent)) return;
    if (this._preference() === preference && this._accent() === accent) return;
    this._preference.set(preference);
    this._accent.set(accent);
    this.writeStoredTheme(preference);
    this.writeStoredAccent(accent);
    this.applyTheme(preference);
    this.applyAccent(accent);
  }

  private notifyChange(): void {
    for (const listener of [...this.changeListeners]) listener();
  }

  private writeStoredTheme(value: ThemePreference): void {
    try {
      if (value === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, value);
    } catch {
      // Private mode or disabled storage: the preference still applies for this session.
    }
  }

  private writeStoredAccent(value: AccentColor): void {
    try {
      if (value === 'emerald') localStorage.removeItem(ACCENT_KEY);
      else localStorage.setItem(ACCENT_KEY, value);
    } catch {
      // Ignore storage failures.
    }
  }

  private readTheme(): ThemePreference {
    try {
      const stored = readMigratedStorage(THEME_KEY, LEGACY_THEME_KEY);
      return isThemePreference(stored) ? stored : 'system';
    } catch {
      return 'system';
    }
  }

  private readAccent(): AccentColor {
    try {
      const stored = readMigratedStorage(ACCENT_KEY, LEGACY_ACCENT_KEY);
      return isAccentColor(stored) ? stored : 'emerald';
    } catch {
      return 'emerald';
    }
  }

  private applyTheme(value: ThemePreference): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (value === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', value);
    this.updateMetaThemeColor();
  }

  private applyAccent(value: AccentColor): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (value === 'emerald') root.removeAttribute('data-accent');
    else root.setAttribute('data-accent', value);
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
    const colors = THEME_COLORS[this._accent()];
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? colors.dark : colors.light);
  }
}
