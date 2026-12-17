import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
  });

  it('defaults to system (automatic) and applies explicit overrides', () => {
    const theme = new ThemeService();
    expect(theme.preference()).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);

    theme.setPreference('dark');
    expect(theme.preference()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('kernote.theme')).toBe('dark');

    theme.setPreference('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    theme.setPreference('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('kernote.theme')).toBeNull();
  });

  it('reads a stored override on startup', () => {
    localStorage.setItem('kernote.theme', 'dark');
    const theme = new ThemeService();
    expect(theme.preference()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('migrates legacy Kerno storage keys on first read', () => {
    localStorage.setItem('kerno.theme', 'dark');
    localStorage.setItem('kerno.accent', 'rose');
    const theme = new ThemeService();
    expect(theme.preference()).toBe('dark');
    expect(theme.accent()).toBe('rose');
    expect(localStorage.getItem('kernote.theme')).toBe('dark');
    expect(localStorage.getItem('kernote.accent')).toBe('rose');
    expect(localStorage.getItem('kerno.theme')).toBeNull();
    expect(localStorage.getItem('kerno.accent')).toBeNull();
  });

  it('applies synced settings without notifying local change listeners', () => {
    const theme = new ThemeService();
    const changed = vi.fn();
    const unsubscribe = theme.onChange(changed);

    theme.setPreference('dark');
    expect(changed).toHaveBeenCalledTimes(1);

    theme.applySynced('light', 'rose');
    expect(theme.preference()).toBe('light');
    expect(theme.accent()).toBe('rose');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-accent')).toBe('rose');
    expect(localStorage.getItem('kernote.theme')).toBe('light');
    expect(localStorage.getItem('kernote.accent')).toBe('rose');
    expect(changed).toHaveBeenCalledTimes(1);

    unsubscribe();
    theme.setAccent('blue');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('switches accent palette, persists it, and returns to the default', () => {
    const theme = new ThemeService();
    expect(theme.accent()).toBe('emerald');
    expect(document.documentElement.hasAttribute('data-accent')).toBe(false);

    theme.setAccent('violet');
    expect(theme.accent()).toBe('violet');
    expect(document.documentElement.getAttribute('data-accent')).toBe('violet');
    expect(localStorage.getItem('kernote.accent')).toBe('violet');

    theme.setAccent('emerald');
    expect(document.documentElement.hasAttribute('data-accent')).toBe(false);
    expect(localStorage.getItem('kernote.accent')).toBeNull();

    localStorage.setItem('kernote.accent', 'rose');
    const reloaded = new ThemeService();
    expect(reloaded.accent()).toBe('rose');
    expect(document.documentElement.getAttribute('data-accent')).toBe('rose');
  });
});
