---
name: kerno-frontend-ui
description: Add or modify Kerno Angular views, components, Tailwind Material 3 styling, i18n dictionary strings, dark-mode tokens, or accessibility behavior. Use for work under web/src/app, web/src/app/i18n, or web/src/styles.css.
---

# Kerno Angular + Tailwind UI (Keep-inspired Material 3)

Stack: Angular 22 standalone, zoneless signals, `@if`/`@for`/`@switch`, OnPush, Tailwind CSS 4, semantic Material tokens, bundled DM Sans Variable.

## Files

- Shell/top bar/global search/drawer/5-tab mobile nav/FAB: `web/src/app/app.ts`, `app.html`
- Routes + dictionary title keys: `web/src/app/app.routes.ts`, `core/title.strategy.ts`
- Providers/app initializer/service worker: `web/src/app/app.config.ts`
- Global tokens + component classes: `web/src/styles.css` (`@theme inline` semantic colors; `light-dark()` palette; `.btn*`, `.icon-btn`, `.field`, `.search-field`, `.card`, `.chip-*`, `.badge-*`, `.label-chip`, `.nav-link*`, `.tab-link*`, `.fab`, `.icon-tile*`, `.elevation-*`, `.notes-grid`, `.no-scrollbar`)
- Language dictionary: `web/src/app/i18n/en.json` (flat keys) + `core/i18n.service.ts` (`t`, dates, durations, rule summaries)
- Theme preference (System/Light/Dark): `core/theme.service.ts` (`data-theme`, `localStorage` key `kerno.theme`, `color-scheme` via `light-dark()`)
- Search query: `core/search.service.ts`
- Shared icons: `web/src/app/ui/icon.ts` (`<app-icon name="..." class="size-5" />`; add `@case` + `IconName` union)
- Views: `web/src/app/features/{notes,due,labels,rules,notifications,settings}/`
- State: inject `KernoStore`, `ItemEditorService`; never call HTTP/IndexedDB from components.

## Strict conventions

- **No hardcoded UI text.** Every visible string, `aria-label`, `title`, placeholder, error message, empty state, and browser title key lives in `en.json`; call `i18n.t('key', params)`. `t()` is typed with `MessageKey`, so missing keys fail the build. Dynamic option arrays use `{ value, labelKey: MessageKey }`. Do not add fallback English literals in components; add dictionary keys (and remove unused keys).
- **No fixed palette classes** (`bg-white`, `text-stone-*`, `bg-emerald-*`, `text-red-*`, etc.). Use semantic tokens (`bg-surface`, `bg-surface-lowest`, `bg-surface-low`, `bg-surface-container`, `text-on-surface`, `text-on-surface-variant`, `text-primary`, `bg-primary-container`, `bg-secondary-container`, `bg-error-container`, `text-error`, `border-outline-variant`, `bg-scrim`). This keeps automatic dark mode working.
- **Sync messages live only in Settings.** Never show sync status, pending counts, last-sync info, or retry/sync buttons in the header, drawer, FAB, cards, or dialogs. `SettingsPageComponent` owns them; `SyncService` is injected there.
- **Keep/Material look:** rounded-3xl composer/settings cards, rounded-2xl note cards with `elevation-1` (no heavy borders), pill chips/buttons, tonal icon tiles, 28px dialog radius (`rounded-t-[28px] sm:rounded-[28px]`), bottom sheet on mobile / centered dialog on `sm+`, extended FAB only on `/notes`, `/due`, `/labels`.
- **Mobile-first layout:** header and main share the `max-w-[1440px]` wrapper; header `px-4 sm:px-6`, desktop brand `md:w-60` with `md:gap-0` so the search pill aligns with main (`drawer w-60 + main px-6`); bottom nav reserves `pb-36` main padding for FAB; 44px (`min-h-11`/`size-11`) touch targets; 16px inputs.
- **Selects with `@for` options:** bind `[selected]="signal() === option.value"` on each `<option>` (not `[value]` on the `<select>`, which can visually miss the initial value before options exist).
- Dialogs: backdrop click closes, inner section stops propagation, `HostListener('document:keydown.escape')`, `role="dialog" aria-modal="true" aria-labelledby`, body overflow lock in `ngOnInit`/`ngOnDestroy`, autofocus first field.
- Icons are inline SVG; add a new icon to `IconName` and an `@case` in `icon.ts`. No icon font/CDN.
- Fonts are bundled via `@fontsource-variable/dm-sans/wght.css` (Angular `styles` array; DM Sans Variable, SIL OFL, deliberately not Roboto); offline support requires `/media/*.woff2` in `ngsw-config.json`. Do not switch to a Google Fonts CDN.

## Adding a view

1. Create `web/src/app/features/<area>/<name>-page.ts` with `OnPush`, inline template, `inject(I18nService)` and `inject(KernoStore)`.
2. Add route in `app.routes.ts` with `title: 'titles.<name>'`; add its dictionary key and `titles.*` entry. Add `titles.<name>` to `en.json`.
3. Add navigation links in both desktop drawer and mobile bottom bar (`app.html`) — bottom bar is 5 tabs (Notes, Due, Labels, Rules, Settings); if adding a destination, reconsider tab budget and keep FAB rules in `App.showFab`.
4. Add all strings to `en.json`; reuse `app-item-card` for note lists.
5. Add pure helpers/tests in `core/*.spec.ts`; run `cd web && npm test && npm run build && npm run check:api`.
6. Verify 500px/mobile and 1280px desktop layouts in light and dark (`data-theme` + Settings), keyboard focus states, and no hardcoded palette/text.

## Formatting

Prettier config: `web/.prettierrc`. `api.types.ts` and build outputs are in `.prettierignore` (generated files are never hand-edited). Production budget: initial < 500kB; component styles < 4kB warning / 8kB error — prefer global classes.
