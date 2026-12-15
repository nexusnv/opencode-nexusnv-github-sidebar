# Sidebar & Panel Polish — Design Spec

- **Date:** 2026-12-14
- **Status:** Approved for specification; implementation plan follows user review
- **Approach:** A — polish pass (no new RPC/GraphQL/config surface)

## Goal

Improve the glanceability and cosmetic quality of the GitHub sidebar and full-list panel using data the plugin already fetches, and fix one real rendering defect in the wide panel. Stay entirely within the plugin's objective: a project-level GitHub workbench that lets the user see repository state and launch a worktree-backed session.

## Non-goals

- No RPC, contract, GraphQL, or JSON Schema changes.
- No new configuration options.
- No attention notifications, review-requested filter, panel search/pagination, session adoption, PR writes, or other items on the deliberate deferral list in `AGENTS.md`.
- No new dependencies.

## Context

- The server already queries `updatedAt` for PRs and issues (`src/server/query.ts`), normalizes it (`src/server/normalize.ts`), validates it in the contract (`src/shared/contract.ts`) and RPC schema (`src/rpc.ts`), but the TUI never renders it.
- `SummaryResponse.fetchedAt` is returned by the server (`src/server/service.ts`) but the TUI only reacts to `status === "stale"`; it never shows when the snapshot was taken.
- `MoreRow` (`src/tui/row.tsx`) renders `+ N more` as inert faint text, even though `openGithubPanel` is already imported and used by the sidebar header (`src/tui/sidebar.tsx`).
- `Marquee` (`src/tui/marquee.tsx`) defaults to `width = 32`, which is appropriate for the ~36-cell sidebar. `PullRow`/`IssueRow` (`src/tui/row.tsx`) never pass a width, so the wide panel inherits 32: hovering a long title there slices it to 32 cells instead of scrolling it. This is a defect.
- Row detail formatting is duplicated: `row.tsx` defines local `pullDetailRest`/`issueDetailRest`, while `format.ts` still exports older `pullDetail`/`issueDetail` that only tests use. This drift should be removed while adding age.

## Design

### 1. Shared time formatter (`src/tui/format.ts`)

```ts
export function timeAgo(epochMs: number, now: number = Date.now()): string
export function relativeAge(iso: string, now: number = Date.now()): string
export function updatedLabel(epochMs: number, now: number = Date.now()): string
```

- `timeAgo` rules, applied to `delta = Math.max(0, now - epochMs)`:
  - non-finite or negative `epochMs` → `""`
  - `delta < 45_000` → `"now"`
  - `delta < 3_600_000` → `"${Math.max(1, Math.floor(delta / 60_000))}m"` (clamped so 45–59s reads `1m`, never `0m`)
  - `delta < 86_400_000` → `"${Math.floor(delta / 3_600_000)}h"`
  - `delta < 2_592_000_000` (30 days) → `"${Math.floor(delta / 86_400_000)}d"`
  - otherwise → `">30d"`
  - future timestamps clamp to `delta = 0` and render `"now"`.
- `relativeAge` uses `Date.parse(iso)`; an unparsable/empty value returns `""`.
- `updatedLabel` returns `""` when `timeAgo` is empty, `"updated just now"` for `"now"`, otherwise `"updated ${age} ago"`.
- No timers are introduced. Values recompute when the existing summary refresh (default 60s) delivers new data; at most `refreshSeconds` of staleness is acceptable for a relative-time cue.

### 2. Row detail consolidation and age (`src/tui/format.ts`, `src/tui/row.tsx`)

- Replace the old `pullDetail`/`issueDetail` signatures with the detail-string formatters currently duplicated in `row.tsx`:
  - `pullDetail(pull: PullView, viewer: string, now?: number): string` → `3c · 1r · @author` plus `· <relativeAge(pull.updatedAt)>` when non-empty.
  - `issueDetail(issue: IssueView, viewer: string, maxLabels: number, now?: number): string` → existing label/owner logic plus `· <relativeAge(issue.updatedAt)>` when non-empty.
  - The `Glyphs` parameter is removed; CI/merge glyphs are rendered as separate colored `<text>` nodes in `row.tsx`.
- Delete `pullDetailRest`, `issueDetailRest`, and the local `viewerMatches` from `row.tsx`; import the shared `pullDetail`/`issueDetail` instead.
- Age is appended **last** so that OpenTUI truncation on the narrow sidebar drops the age before CI, merge state, counts, or author.
- Update `test/tui-format.test.ts` expectations for the new signatures and trailing age (tests inject a fixed `now` for determinism).

### 3. Freshness cue (`src/tui/sidebar.tsx`, `src/tui/panel.tsx`)

- In the sidebar `Header` subline memo, append the compact `timeAgo(props.summary().fetchedAt)` token when data is present and `fetchedAt > 0` — the ~36-cell sidebar cannot afford the verbose label without truncating totals.
- In the wide `PanelHeader` subline memo, append `updatedLabel(props.summary().fetchedAt)` under the same guard.
- Keep the existing `"stale"` part; the combined output reads `stale · updated 6m ago`.
- No change to `SummaryResponse` or its validator.

### 4. Clickable "+N more" (`src/tui/row.tsx`, `src/tui/sidebar.tsx`)

- `MoreRow` gains `onActivate?: () => void`, invoked on left mouse-up with the same button guard used by other row controls.
- Its color changes from `theme.text.faint` to `theme.text.muted` so it reads as actionable.
- In `PullRows` and `IssueRows`, pass `onActivate={() => openGithubPanel(props.context)}`. `openGithubPanel` is already imported in `sidebar.tsx` for the header's panel icon, so no new import is needed.
- Panel "more" entries are left as plain text: the panel is already the full list, so there is nothing further to open there.

### 5. Panel marquee opt-out (`src/tui/marquee.tsx`, `src/tui/row.tsx`, `src/tui/panel.tsx`)

- `Marquee` gains `scroll?: boolean` (default `true`). When `false`, render the full text directly with no mouse handlers and no interval. Hooks remain unconditional; the effect body returns early when scrolling is disabled, so no interval or cleanup is registered.
- Extract the pure `marqueeWindow(text, hovered, offset, width)` helper and use it from `createMemo`; export it for unit tests.
- `PullRow`/`IssueRow` gain `scrollTitle?: boolean` (default `true`) forwarded to `Marquee`.
- The panel passes `scrollTitle={false}` at both row call sites; the sidebar leaves the default, preserving hover scrolling there.

### 6. Screenshots (`docs/sidebar.png`, `docs/panel.png`)

- Regenerate both images after the code change so they show the current UI (no section rules, larger chevrons, accent-colored titles, colored CI/merge status, hidden empty sections).
- These captures require a running OpenCode host with a GitHub token. If that environment is unavailable in this workspace, leave the images unchanged and note in the final report that regeneration is a follow-up to run on a host; do not fabricate images.

## Error handling

- The time formatter never throws: invalid input yields `""` and is filtered out of detail strings and sublines.
- `MoreRow` reuses the guarded `openGithubPanel`, which reports a toast when no session panel is available.
- No new network calls, no new failure modes, no new secrets or token exposure.

## Data flow (unchanged)

Server GraphQL snapshot → `SummaryResponse` (`fetchedAt`, per-item `updatedAt`) → `isSummaryResponse` validator → TUI signals in `createSidebarState` → pure formatters in `format.ts` → `Sidebar`/`GithubPanel` rows. No new RPC methods or fields.

## Testing

- `test/tui-format.test.ts`: `timeAgo` boundary cases (45s, 1m, 1h, 30d, invalid, future), `relativeAge` with a fixed `now`, `updatedLabel`, and updated `pullDetail`/`issueDetail` expectations including trailing age.
- `test/marquee.test.ts` (new): pure `marqueeWindow` cases — short text, not hovered, hovered with offset, and width boundaries.
- `test/tui.test.tsx`: a fixture with `moreCount > 0`; click the `+ N more` row using the existing `mockMouse.click` helper and assert the panel open call on the fake context. Determine coordinates from the rendered frame as existing tests do.
- `test/tui-panel.test.tsx`: a long-title row renders its full title with `scrollTitle={false}` and no hover handlers.
- `bun run check` (format, lint, typecheck, tests) and `bun run pack:check` must pass.

## Files affected

- Source: `src/tui/format.ts`, `src/tui/row.tsx`, `src/tui/marquee.tsx`, `src/tui/sidebar.tsx`, `src/tui/panel.tsx`.
- Tests: `test/tui-format.test.ts`, `test/marquee.test.ts`, `test/tui.test.tsx`, `test/tui-panel.test.tsx`.
- Docs: `docs/sidebar.png`, `docs/panel.png` (environment permitting).

## Risks and trade-offs

- Relative times use the **client** clock and are only as fresh as the refresh interval; this is a glanceable cue, not an audit timestamp.
- Appending age to the detail line means it is the first thing truncated in the narrow sidebar. This is intentional: CI/merge/author survive truncation.
- Disabling marquee in the panel sacrifices a hover animation that was never useful in a wide surface and fixes a real truncation defect.
- Screenshot regeneration is environment-dependent and may remain a documented follow-up.
