/**
 * Read a renamed localStorage key, migrating the legacy value on first access.
 * Keeps existing sessions/preferences working after the Kerno -> Kernote rename.
 */
export function readMigratedStorage(key: string, legacyKey: string): string | null {
  try {
    const current = localStorage.getItem(key);
    if (current !== null) return current;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy === null) return null;
    localStorage.setItem(key, legacy);
    localStorage.removeItem(legacyKey);
    return legacy;
  } catch {
    return null;
  }
}
