# Frontend conventions (apps/web)

These rules keep every module page consistent with the "industrial console" design system.
Read `src/pages/node/overview/overview-page.tsx` first — it is the reference implementation.

## Stack
React 19 + Vite + Tailwind v4 + Radix (`radix-ui` package) restyled shadcn-style + lucide-react + TanStack Query + sonner.
Path alias `@/` = `apps/web/src`. Shared types/i18n/helpers come from `@ai1panel/shared`.

## Typography (strict)
Only these size utilities exist — never use `text-xs/sm/base/lg/xl` or arbitrary px sizes:
- `text-display` (24px) – the page `<h1>` only (use `PageHeader`)
- `text-title` (18px) – dialog/sheet titles, big metric numbers
- `text-body` (14px) – default for everything
- `text-meta` (13px) – table secondary info, hints, timestamps
Differentiate with weight (`font-medium`/`font-semibold`) and colour (`text-fg` / `text-muted`), not new sizes.
Numbers/percentages/sizes: add the `tabular` utility. IDs, ports, paths, image names: `<Mono>` (monospace, muted).
Sentence case labels. No ALL CAPS, no eyebrow labels above headings, no decorative `01/02` numbering.

## Colour tokens (Tailwind classes)
Surfaces: `bg-canvas` (page), `bg-surface` (panels), `bg-subtle` (hover/segment track), `bg-inset` (code/input wells).
Lines: `border-line` (1px hairline, default), `border-line-strong`.
Text: `text-fg`, `text-muted`. Accent: `bg-accent text-accent-fg`, `text-accent`, `bg-accent-soft`.
Status (only for genuine state): `ok`, `warn`, `danger`, `idle` → use `<Status tone=...>` component.
Never introduce new hex colours. No shadows on panels (only overlays have shadows). No gradients.

## Layout
- Page root: `<div className="flex flex-col gap-5">` → `<PageHeader title=… description=… actions=…/>` → content.
- Group content with `<Panel title actions>` (flat surface + 1px border). **Never nest Panels/cards inside each other.**
- Sub-sections of a module (e.g. containers / compose / images) = `<Segmented>` control in the PageHeader actions
  or Panel actions, state kept in the URL search param `?tab=` (use `useSearchParams`).
- Tables: `Table/THead/TBody/Tr/Th/Td` from `@/components/ui/table`. Row actions: up to 2 inline icon buttons
  (`Button variant="ghost" size="icon"` + `Tooltip`) and a `DropdownMenu` (`MoreHorizontal`) for the rest.
  Destructive items use `danger` and must go through `useConfirm()`.
- Loading: `<LoadingRows/>`; errors: `<ErrorState error onRetry/>`; empty: `<EmptyState title body/>`; pagination: `<Pagination/>`.
- Detail/edit flows open in a right drawer: `<Dialog open onOpenChange><SheetContent title width="md|lg|xl" footer>…`.
  Small forms may use `DialogContent` (centered).
- One primary button (`variant="primary"`) per view at most (usually "create"/"save"). Everything else `secondary`/`ghost`.
- Mode/filter choices use `Segmented` or `Select`, never a row of separate buttons.
- Must work at 390px width: toolbars `flex-wrap`, tables scroll horizontally (Table does this), hide low-value columns with `hidden md:table-cell`.

## Data
- Node id: `const nodeId = useNodeId()` (from `@/lib/hooks`).
- Reads: `useQuery({ queryKey: qk.node(nodeId, '<module>', ...), queryFn: () => nodeApi<T>(nodeId, '<path>', body?) })`.
  `nodeApi(nodeId, path, body?, method?)` POSTs when a body is given, else GETs.
- Writes: `const act = useAction(fn, { success: t('…'), invalidate: [qk.node(nodeId, '<module>')] })` — handles error toasts.
- Downloads: plain `<a href={nodeUrl(nodeId, 'files/download?path=' + encodeURIComponent(p))}>`.
- Uploads: `upload(nodeUrl(nodeId, 'files/upload'), formData)` from `@/lib/api`.
- Server endpoints for each module live in `apps/server/src/routes/nodes/<module>.ts` — read them for exact request/response shapes.
  Response types are in `packages/shared/src/types/onepanel.ts` (`Op*`).

## i18n
All UI text via `t('key')` from `@ai1panel/shared`. Add missing keys to the module's own dictionary file
`packages/shared/src/i18n/zh-CN/<module>.ts` (do not edit other modules' files). Keys are type-checked.
Copy is direct and short; no em-dashes.

## Reusable components
- `@/components/ui/*`: Button, Input/Textarea/Field/Label, Select, Switch, Segmented, Dialog/DialogContent/SheetContent,
  DropdownMenu*, Tooltip, useConfirm, Table*, Skeleton.
- `@/components/ops/primitives`: Status, MetricBar, Sparkline, PageHeader, Panel, EmptyState, ErrorState, LoadingRows,
  Spinner, SearchInput, Pagination, Mono, loadTone.
- `@/components/ops/log-viewer`: `useLogStream(url)` (SSE) + `<LogViewer lines state error onClear/>` for any log text
  (static logs: pass `lines={text.split('\n')}`).
- `@/components/ops/code-editor`: `<CodeEditor value onChange language onSave readOnly/>`, `languageFor(filename)`.
- `@/components/ops/terminal-view`: `<TerminalView nodeId target={{kind,...}} active onState reconnectKey/>`.
- Icons: lucide-react only, default size via Button (`[&_svg]:size-4`).

## Motion
Use existing `transition-ui` utility (160ms ease-out, explicit properties). Never `transition-all`. No idle animations.

## Verification
From repo root: `npx tsc -p apps/web/tsconfig.json` and `npx tsc -p packages/shared/tsconfig.json` must be clean.
