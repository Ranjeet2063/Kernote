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
    expect(localStorage.getItem('kerno.theme')).toBe('dark');

    theme.setPreference('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    theme.setPreference('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('kerno.theme')).toBeNull();
  });

  it('reads a stored override on startup', () => {
    localStorage.setItem('kerno.theme', 'dark');
    const theme = new ThemeService();
    expect(theme.preference()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('switches accent palette, persists it, and returns to the default', () => {
    const theme = new ThemeService();
    expect(theme.accent()).toBe('emerald');
    expect(document.documentElement.hasAttribute('data-accent')).toBe(false);

    theme.setAccent('violet');
    expect(theme.accent()).toBe('violet');
    expect(document.documentElement.getAttribute('data-accent')).toBe('violet');
    expect(localStorage.getItem('kerno.accent')).toBe('violet');

    theme.setAccent('emerald');
    expect(document.documentElement.hasAttribute('data-accent')).toBe(false);
    expect(localStorage.getItem('kerno.accent')).toBeNull();

    localStorage.setItem('kerno.accent', 'rose');
    const reloaded = new ThemeService();
    expect(reloaded.accent()).toBe('rose');
    expect(document.documentElement.getAttribute('data-accent')).toBe('rose');
  });
});
