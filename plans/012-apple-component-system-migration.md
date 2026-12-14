# 012 — Apple Component System Migration

- Superseded by [013 · OneMoreThink Liquid Glass](./013-liquid-glass-migration.md)
- **Baseline**: `823db33` plus the uncommitted 011 refactor
- **Scope**: `web-mui/**`; API, database, auth, routes, i18n, exports and chat
  behaviour stay unchanged
- **Dependency**: `glisse@1.0.2`
- **Follows**: [011 — Apple Design Language Full Refactor](./011-glisse-liquid-glass-refactor.md)

## 1. Why This Follow-up Exists

Plan 011 replaced the application frame, fonts and primary controls, but many
page-level components still carried their pre-refactor skins. The result was a
single shell containing two visual systems: Glisse glass around legacy white
cards, raw tables, underlined tab bars, bespoke search fields and mixed labels.

Plan 012 finishes the migration at component level. It is not a colour remap.
Every interactive control, grouped surface, data table, dialog, list, empty
state and reader panel must use the Apple primitives or a documented native
exception.

## 2. Component Contract

Use Glisse directly underneath the shared primitives:

| Primitive                 | Implementation                                           |
| ------------------------- | -------------------------------------------------------- |
| Button / text button      | Glisse `Button`; text actions use the shared text button |
| Input / search            | Glisse `Input` / `SearchField`                           |
| Select / checkbox         | Glisse `Select` / `Checkbox`                             |
| Tabs                      | Glisse `TabBar` through the shared tab API               |
| Dialog / alert            | Glisse `Modal` / `Dialog`                                |
| Scroll area               | Glisse `ScrollArea`                                      |
| Sidebar / toolbar / sheet | Glisse shell components                                  |
| Table                     | Semantic shared `DataTable` primitive                    |
| Textarea                  | Native textarea on `Glass`                               |
| Toast                     | `Glass` plus `aria-live`                                 |
| Chart tooltip             | Recharts renderer on Apple tokens                        |

Documented native exceptions must not recreate glass, borders or shadows. Layout
utilities may be used; control skins may not.

## 3. Visual Rules

- Apple system labels, separators, grouped backgrounds and system blue only.
- UI type uses SF Pro/system sans. Long-form reading uses New York only.
- No Otero green, paper texture, editorial serif, uppercase eyebrow labels or
  legacy shadcn card/tab/table/badge skins.
- Page content sits in grouped Apple surfaces. Repeated cards stay quiet and do
  not multiply backdrop blur.
- Tables use the shared Apple table treatment; mobile tables become grouped
  lists where possible.
- Icon-only controls have an accessible label.
- Focus, hover, pressed and reduced-motion states come from Glisse or Apple
  tokens.

## 4. Migration Phases

1. **Audit**: inventory old imports, raw controls, legacy classes and dead files.
2. **Shared pages**: Home, Journals, Search, Author, Library list and public item
   cards.
3. **Reader**: item page, detail modal, metadata forms, attachments, tables,
   Markdown, full-text and table of contents.
4. **Workbench**: collection flows, import/new-item dialogs, chat, Crossref,
   calibration, MinerU log, Merkle view and author graph.
5. **Data surfaces**: Dashboard charts, tables and modal, Admin panels, Docs,
   Agents, 404.
6. **Cleanup**: remove the old `components/ui` tree, dead CSS and unused
   dependencies/imports.
7. **Verification**: lint, production build, Go tests, UI smoke, responsive
   screenshots, light/dark, keyboard and reduced-motion checks.

## 5. Acceptance Gates

Static:

```sh
rg -n "@/components/ui/" web-mui/app web-mui/components
rg -n '<(input|button|select|textarea|table|dialog)\b' web-mui/components web-mui/app
rg -n 'app-card|app-chip|app-tabs|app-list-panel|font-display|text-brand' web-mui/components web-mui/app
```

The first search must be empty. Remaining raw-control matches must be documented
native exceptions or removed. The third search must be empty in page code.

Runtime:

```sh
(cd server && go test -mod=readonly ./... && go vet -mod=readonly ./...)
npm --prefix web-mui run lint
npm --prefix web-mui run build
node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 \
  --artifacts artifacts/ui-apple-012 --timeout 90000
```

Screenshot matrix: Home, Library, item page, item detail, Search, Journals,
Author, Dashboard, Admin, Docs and 404 at 1440×1000, 1024×768 and 390×844 in
light and dark. No horizontal overflow, hydration errors, console errors or
mixed legacy skins.

## 6. Done

- Every visible component belongs to one Apple component system.
- No old `components/ui` runtime or legacy page skins remain.
- Library and the rest of the site feel like one application.
- Routes, permissions, i18n, SEO, PDF/export, chat and admin behaviour are
  unchanged.

## 7. Verification

Completed on 2026-12-13:

- `go test -mod=readonly ./...` and `go vet -mod=readonly ./...` pass.
- `npm --prefix web-mui run lint` passes.
- `npm --prefix web-mui run build` passes, including the final chat portal fix.
- `node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 --require-auth`
  passes home, Library, Journals, Search, Dashboard, Admin, Docs, item detail,
  export, chat confirmation, author and mobile overflow checks.
- The `components/ui` compatibility tree is deleted, and static audits find no
  legacy page skins or unapproved controls.
