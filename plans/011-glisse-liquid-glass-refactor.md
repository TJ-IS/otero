# 011 — Apple Design Language Full Refactor

- Superseded by [013 · OneMoreThink Liquid Glass](./013-liquid-glass-migration.md)
- **Baseline**: `823db33` (`web-mui` already locale-first)
- **Scope**: `web-mui/**`; Go API, database, auth, URLs and SEO contracts stay unchanged
- **Dependency**: `glisse@1.0.2`
- **Target**: one Apple-style application shell, one component system, no MUI/Emotion
- **Follow-up**: [012 — Apple Component System Migration](./012-apple-component-system-migration.md)

## 1. Decision

The frontend adopts Apple's visual language completely. It does not preserve the
former Otero green, paper, Instrument Serif or editorial "reading room" styling.

The finished product should feel like one native-quality research app:

- macOS/iPadOS-style glass sidebar and toolbar;
- SF Pro for UI, New York for long-form reading;
- Apple system blue as the only accent;
- a local Tahoe-inspired blue/pink/green wallpaper behind the glass;
- Apple grouped surfaces, separators, typography, focus rings and motion;
- Library as a normal page inside the same shell, never a second application.

## 2. Design system

### 2.1 Typography

```css
--font-ui:
  -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Helvetica Neue',
  'PingFang SC', 'Hiragino Sans GB', sans-serif;
--font-reading: 'New York', ui-serif, 'Songti SC', STSong, Georgia, serif;
```

- No bundled Geist, Instrument Serif or Noto Serif SC.
- UI headings use tight Apple tracking; body copy uses normal tracking.
- Long abstracts, article bodies and Markdown use the reading stack.
- Uppercase eyebrows are removed. Page context comes from the toolbar.

### 2.2 Colour

- Accent: `#007AFF` light, `#0A84FF` dark.
- Labels: Apple's primary/secondary/tertiary label system.
- Grouped background: `systemGroupedBackground` equivalents.
- Separators: Apple separator opacity, never a green tint.
- Destructive: system red.
- Chart palette: system blue, green, orange, purple, pink, teal, yellow, indigo.

Glisse's `--lg-*` variables keep their defaults where possible. Overrides are
limited to accent blue, reading surfaces and focus/selection colours.

### 2.3 Material and layout

```text
wallpaper (fixed, local CSS gradient + noise)
└── SidebarProvider
    ├── Sidebar                  glass, icon-collapsible on desktop
    └── SidebarInset
        ├── AppToolbar           glass toolbar, page title + actions
        ├── Glass content window one large rounded content surface
        │   ├── page content
        │   └── footer
        └── AppMobileNav         floating TabBar + More sheet
```

- The wallpaper is the only ambient image. It is local, static and
  `pointer-events: none`.
- The content window is the one large glass panel. Cards inside use Apple
  grouped surfaces, not repeated blur.
- Long reading text sits on an opaque-enough reading surface for AA contrast.
- One page container: `.app-page`; wide data pages add `.app-page--wide`.
- Desktop sidebar: 248px expanded / 52px icon rail.
- Mobile: sidebar is an overlay opened by the toolbar trigger; bottom `TabBar`
  handles primary navigation and a `Sheet` handles the rest.

## 3. Shell and navigation

- `SidebarProvider breakpoint={900}`.
- `AppSidebar`: brand, Browse, Workspace, Resources, Administration, utilities.
- `AppToolbar`: top-level section title, page actions, language/theme/wallet.
- `PageActions` remains the page action slot and renders only Glisse controls.
- `AppMobileNav`: Home / Library / Search / More.
- All locale routes share the shell, including Library, Dashboard, Admin, Docs
  and item pages.
- `/workbench/*` 308 redirects remain; the workbench visual entry does not.

## 4. Component policy

Use Glisse directly for:

`Button`, `Checkbox`, `Combobox`, `ContextMenu`, `Dialog`, `Glass`, `Input`,
`Menu`, `Modal`, `Progress`, `RadioGroup`, `ScrollArea`, `SearchField`,
`SegmentedControl`, `Select`, `Sheet`, `Sidebar`, `Slider`, `Spinner`,
`Stepper`, `Switch`, `TabBar`, `Toolbar`.

Documented native exceptions:

- `Table` (semantic table + virtual rows);
- `Textarea` (native textarea matching Glisse field material);
- `Toast` (Glass + `aria-live`);
- `ChartTooltip` (Recharts);
- tabs (no Glisse tab primitive; use a native accessible tablist);
- dropdowns with arbitrary rich content are refactored to `Menu items`, not
  reimplemented.

Rules:

- Do not add `backdrop-filter`, custom backgrounds, borders or z-index to Glisse
  components.
- Do not wrap every control in `Glass`; controls already carry glass.
- Icon-only controls need `aria-label`.
- Primary actions use `Button variant="filled"`.
- All old `components/ui/*` compound APIs are either migrated to Glisse or
  reduced to thin native exceptions.

## 5. Library

Library becomes a normal page:

- remove the `h-[calc(100dvh-...)]` secondary viewport;
- remove the duplicate page title and uppercase eyebrow;
- toolbar: search field, journal filter, year chip, view switch, count, actions;
- results: Apple grouped list by default; table for editors on desktop;
- item panel: large `Modal` on desktop and `Sheet fullWidth` on mobile;
- `LibraryWorkbench` becomes `LibraryActions`;
- Collections uses a `Modal`; New item uses a `Modal`; delete uses `Dialog`;
- add-to-collection uses `Combobox`/`Select`;
- keep virtual scrolling, keyboard row selection, import, batch parse and
  infinite loading.

## 6. Public pages and reader

- Home: hero, search, stats and timeline in Apple grouped panels.
- Journals: numbered grouped list with count and external links.
- Search: sticky search controls, grouped result rows, item modal.
- Author: grouped publication list.
- Item: title/byline reading header, segmented tabs, sticky TOC, readable body.
- Markdown/KaTeX keep their rendering chain; styles use SF/New York, system
  blue links and Apple tables/code blocks.
- Chat: glass panel on desktop, `Sheet` on mobile; native textarea exception.

## 7. Dashboard, Admin, Docs

- Dashboard cards: Apple grouped surfaces; charts use system palette.
- Admin: grouped tables, Glisse inputs/selects/buttons, native confirm dialog.
- Docs: grouped endpoint list, copy actions, code blocks.
- No MUI layout wrappers or theme dependencies.

## 8. Migration phases

1. **Foundation**: Apple tokens, wallpaper, SF/New York stacks, content window,
   shell breakpoint and mobile sidebar fix.
2. **Primitives**: remove MUI from `components/ui/*`; adopt Glisse for
   Button/Input/Select/Dialog/Modal/Checkbox/Menu; native exceptions for
   Table/Textarea/Toast/Tabs/Tooltip.
3. **Library**: page layout, actions, list, table, item modal.
4. **Public + reader**: Home, Journals, Search, Author, Item, Chat.
5. **Dashboard/Admin/Docs**: cards, tables, charts, forms, empty states.
6. **Cleanup**: delete MUI/Emotion/font packages, old theme, dead shadcn files,
   old workbench CSS and visual tokens.
7. **Verification**: Go tests, lint, production build, API smoke, browser smoke,
   light/dark, desktop/mobile, keyboard and reduced motion.

## 9. Verification

```sh
(cd server && go test -mod=readonly ./... && go vet -mod=readonly ./...)
npm --prefix web-mui run lint
npm --prefix web-mui run build
npm run smoke -- --base http://127.0.0.1:3100 --timeout 90000
node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 \
  --artifacts /tmp/otero-ui-apple --timeout 90000
```

Static gates:

- no `@mui` or `@emotion` imports/dependencies;
- no `Instrument Serif`, `Noto Serif SC` or `Geist Variable` imports;
- no `data-mui-color-scheme`;
- no custom `backdrop-filter` in app components;
- no second full-viewport Library shell;
- no duplicate visible page title in toolbar and content.

Route matrix:

- `/en`, `/zh-CN`
- `/library`
- `/items/:key`
- `/search`, `/journals`, `/authors/:id`
- `/dashboard/*`
- `/admin/*`
- `/docs/*`, 404

Every route at 1440, 1024 and 390px in light and dark, with one keyboard pass.

## 10. Done

- Every route uses the same sidebar/toolbar/content-window shell.
- Library looks and behaves like part of the site.
- No visible Otero green or editorial-serif styling remains.
- Only Apple system fonts and Apple system accent colours are used.
- No MUI/Emotion runtime remains.
- All URLs, auth, permissions, i18n, SEO, import, PDF, chat and admin behaviour
  are unchanged.

## 11. Verification (2026-12-12)

- `(cd server && go test -mod=readonly ./... && go vet -mod=readonly ./...)`: pass.
- `npm --prefix web-mui run lint`: pass.
- `npm --prefix web-mui run build`: pass.
- `node scripts/smoke-ui.mjs --base http://127.0.0.1:3100`: all routes pass,
  including library search, item detail/export/close, chat clear confirmation,
  duplicate tabs, and mobile library overflow.
- Visual QA at 1440×1000, 1024×768 and 390×844 in light and dark for Home,
  Library, Search, Journals, Item, Author, Dashboard, Admin, Docs and 404:
  no horizontal page scroll; mobile dialogs are full-height and scrollable.
- Fixed during verification: first-paint sidebar room (Glisse CSS now loads in
  the initial stylesheet), modal width/height overrides (uses `--lg-modal-*`),
  nested-dialog size leakage, item page grid when no TOC exists, detail header
  clearance, mobile detail title wrapping, and SSR/client origin hydration on
  Docs/Agents pages.
