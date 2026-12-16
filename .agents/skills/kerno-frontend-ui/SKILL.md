---
name: kerno-frontend-ui
description: Add or modify Kerno Angular views, components, Tailwind styling, or accessibility behavior. Use for work under web/src/app/features, web/src/app/ui, web/src/app/app.*, or web/src/styles.css.
---

# Kerno Angular + Tailwind UI

Stack: Angular 22 standalone components, zoneless signals, `@if`/`@for`/`@switch`, OnPush, Tailwind CSS 4 via PostCSS. Mobile-first, restrained, high-contrast, accessible.

## Files

- Shell/header/sidebar/bottom nav: `web/src/app/app.ts`, `app.html`
- Routes + lazy-free page imports: `web/src/app/app.routes.ts`
- Providers + app initializer + service worker: `web/src/app/app.config.ts`
- Global tokens/utilities: `web/src/styles.css` (`.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.icon-btn`, `.field`, `.label-text`, `.hint-text`, `.card`, `.chip-*`, `.badge-*`, `.nav-link*`, `.tab-link*`)
- Shared icon set: `web/src/app/ui/icon.ts` (`<app-icon name="..." class="size-5" />`; add new `@case` + `IconName` union for new icons)
- Views: `web/src/app/features/{notes,due,labels,rules,notifications}/`
- State: inject `KernoStore`, `ItemEditorService`; never call HTTP/IndexedDB from components.

## UI conventions

- Mobile-first: comfortable 44px (`min-h-11` / `size-11`) touch targets, bottom tab bar under `md`, sticky header, content max-w-3xl, bottom padding `pb-28` on main for tab bar.
- Use existing component classes instead of repeating long Tailwind chains. Stone neutrals + emerald primary; red for destructive/overdue; amber for automation hints.
- Every icon-only button needs `aria-label`; toggle buttons use `aria-pressed`; switches use `role="switch"` + `aria-checked`; forms use explicit `<label for>`; errors use `role="alert"`.
- Dialogs: backdrop click closes, inner section stops propagation, `HostListener('document:keydown.escape')`, `role="dialog" aria-modal="true" aria-labelledby`, lock body overflow in `ngOnInit` and restore in `ngOnDestroy`, autofocus first field.
- Use text inputs with `min-w-0 flex-1` inside flex rows; datetime inputs use `.field`; no custom date pickers.
- Timestamps: store UTC ISO, display with `formatCompactDateTime` / `toLocalInput` / `fromLocalInput` from `core/item-utils.ts`.
- No heavy shadows/gradients/animations. Only functional transitions (color checks, spinner while syncing, chevron rotation).
- Routing filter state lives in query params (`/notes?label=Work`, `/notes?archived=1`) bound via `withComponentInputBinding()` to component `input()` signals.

## Adding a view

1. Create `web/src/app/features/<area>/<name>-page.ts` with `ChangeDetectionStrategy.OnPush`, inline template, `inject(KernoStore)`.
2. Add route in `app.routes.ts` and navigation links in both desktop sidebar and mobile bottom bar in `app.html` (keep bottom bar to 4 tabs).
3. Reuse `app-item-card` for item lists so completion, pin, checklist, overdue and label rendering stay consistent.
4. Add pure helpers/tests in `web/src/app/core/item-utils.ts` / `*.spec.ts`.
5. Verify `cd web && npm test && npm run build`; check a 360px-wide viewport and keyboard focus states.

## Style/formatting

Prettier config is in `web/.prettierrc`. `npm run build` enforces bundle budgets (initial warning 500kB / error 1MB; component style 4kB/8kB — prefer global classes over large component styles).
