# Sidebar & Panel Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Surface already-fetched freshness data, make the "+N more" affordance actionable, and fix the panel marquee truncation bug — all without changing RPC, GraphQL, or configuration.

**Architecture:** The server already sends `updatedAt` per item and `fetchedAt` for the snapshot; the TUI adds pure formatters in `src/tui/format.ts` and renders their output in `Sidebar`, `GithubPanel`, and the shared rows. `Marquee` gains an explicit opt-out so the wide panel renders full titles, while the narrow sidebar keeps hover scrolling. State, RPC, and auth paths are untouched.

**Tech Stack:** TypeScript ESM, Bun, Solid JSX (`@jsxImportSource @opentui/solid`), OpenTUI `testRender`, `bun:test`, Prettier, oxlint, `tsc --noEmit`.

---

## File structure

| File                                 | Responsibility                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| `src/tui/format.ts`                  | Pure time formatters and the single source of truth for row detail strings         |
| `src/tui/row.tsx`                    | Shared `PullRow`/`IssueRow`/`MoreRow` presentation; no duplicated formatting logic |
| `src/tui/marquee.tsx`                | Marquee rendering with a testable pure window helper and `scroll` opt-out          |
| `src/tui/sidebar.tsx`                | Sidebar header freshness line; clickable more-count rows                           |
| `src/tui/panel.tsx`                  | Panel header freshness line; disables title scrolling for wide rows                |
| `test/tui-format.test.ts`            | Formatter unit tests                                                               |
| `test/marquee.test.ts`               | Pure marquee window unit tests                                                     |
| `test/tui.test.tsx`                  | Sidebar render/click tests                                                         |
| `test/tui-panel.test.tsx`            | Panel render tests                                                                 |
| `docs/sidebar.png`, `docs/panel.png` | Captures of the current UI (environment permitting)                                |

---

### Task 1: Pure relative-time formatters

**Files:**

- Modify: `src/tui/format.ts` (add three exports after `formatCount`, around line 137)
- Test: `test/tui-format.test.ts`

- [ ] **Step 1: Write the failing tests**

Add to the import list at the top of `test/tui-format.test.ts`:

```ts
  relativeAge,
  timeAgo,
  updatedLabel,
```

Append this block at the end of the file:

```ts
describe("relative time", () => {
  const now = Date.parse("2026-10-27T12:00:00Z")

  test("formats compact ages at the boundaries", () => {
    expect(timeAgo(now, now)).toBe("now")
    expect(timeAgo(now - 44_000, now)).toBe("now")
    expect(timeAgo(now - 45_000, now)).toBe("1m")
    expect(timeAgo(now - 59 * 60_000, now)).toBe("59m")
    expect(timeAgo(now - 60 * 60_000, now)).toBe("1h")
    expect(timeAgo(now - 23 * 3_600_000, now)).toBe("23h")
    expect(timeAgo(now - 24 * 3_600_000, now)).toBe("1d")
    expect(timeAgo(now - 29 * 86_400_000, now)).toBe("29d")
    expect(timeAgo(now - 30 * 86_400_000, now)).toBe(">30d")
  })

  test("is defensive about invalid and future input", () => {
    expect(timeAgo(Number.NaN, now)).toBe("")
    expect(timeAgo(-1, now)).toBe("")
    expect(timeAgo(now + 60_000, now)).toBe("now")
    expect(relativeAge("", now)).toBe("")
    expect(relativeAge("not-a-date", now)).toBe("")
    expect(relativeAge("2026-10-27T11:00:00Z", now)).toBe("1h")
  })

  test("builds a freshness label without a double 'ago'", () => {
    expect(updatedLabel(now, now)).toBe("updated just now")
    expect(updatedLabel(now - 6 * 60_000, now)).toBe("updated 6m ago")
    expect(updatedLabel(Number.NaN, now)).toBe("")
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun test test/tui-format.test.ts`
Expected: FAIL — `timeAgo is not a function` (three new tests).

- [ ] **Step 3: Implement the formatters**

Insert immediately after `formatCount` in `src/tui/format.ts`:

```ts
/** Compact relative age for a timestamp already on the RPC wire. */
export function timeAgo(epochMs: number, now: number = Date.now()): string {
  if (!Number.isFinite(epochMs) || epochMs < 0) return ""
  const delta = Math.max(0, now - epochMs)
  if (delta < 45_000) return "now"
  if (delta < 3_600_000) return `${Math.max(1, Math.floor(delta / 60_000))}m`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h`
  if (delta < 2_592_000_000) return `${Math.floor(delta / 86_400_000)}d`
  return ">30d"
}

export function relativeAge(iso: string, now: number = Date.now()): string {
  const parsed = Date.parse(iso)
  return Number.isNaN(parsed) ? "" : timeAgo(parsed, now)
}

export function updatedLabel(epochMs: number, now: number = Date.now()): string {
  const age = timeAgo(epochMs, now)
  if (!age) return ""
  return age === "now" ? "updated just now" : `updated ${age} ago`
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `bun test test/tui-format.test.ts`
Expected: PASS — all tests including the three new ones.

- [ ] **Step 5: Commit**

```bash
git add src/tui/format.ts test/tui-format.test.ts
git commit -m "feat(tui): add relative-time formatters"
```

---

### Task 2: Consolidate row detail formatting and append age

**Files:**

- Modify: `src/tui/format.ts` (replace `authorLabel` through `issueDetail`, lines 156–186)
- Modify: `src/tui/row.tsx` (imports, `PullRow`, `IssueRow`, delete three local helpers)
- Test: `test/tui-format.test.ts`

- [ ] **Step 1: Write the failing tests**

Replace the `row details` describe block in `test/tui-format.test.ts` with:

```ts
describe("row details", () => {
  const now = Date.parse("2026-10-27T12:00:00Z")

  test("renders author labels and the ghost fallback", () => {
    expect(authorLabel(" me ")).toBe("@me")
    expect(authorLabel("   ")).toBe("@ghost")
  })

  test("summarizes a pull request with trailing age", () => {
    expect(pullDetail(pullView({ updatedAt: "2026-10-27T11:00:00Z" }), "me", now)).toBe("3c · 1r · @me · 1h")
    expect(pullDetail(pullView({ isMine: true, author: "someone", updatedAt: "" }), "", now)).toContain("@someone")
    expect(pullDetail(pullView({ updatedAt: "not-a-date" }), "me", now)).toBe("3c · 1r · @me")
  })

  test("bounds issue labels, flags assignment, and appends age", () => {
    const issue = issueView({ labels: ["a", "b", "c"], assignees: ["ME"], updatedAt: "2026-10-27T11:30:00Z" })
    expect(issueDetail(issue, "me", 1, now)).toBe("2c · a · +2 · assigned · 30m")
    expect(issueDetail(issueView({ updatedAt: "" }), "other", 0, now)).toBe("2c · @other")
    expect(issueDetail(issueView({ updatedAt: "" }), "", 5, now)).toBe("2c · a · b · c · @other")
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bun test test/tui-format.test.ts`
Expected: FAIL — `pullDetail` called with three arguments still expects `Glyphs` and emits CI/merge text; `issueDetail` ignores age.

- [ ] **Step 3: Replace the formatters in `format.ts`**

Replace the existing block from `export function authorLabel` through the end of `export function issueDetail` with:

```ts
export function authorLabel(login: string): string {
  const value = login.trim()
  return value ? `@${value}` : "@ghost"
}

function viewerMatches(value: string, viewer: string): boolean {
  return viewer.length > 0 && value.toLowerCase() === viewer.toLowerCase()
}

function appendAge(parts: string[], age: string): string {
  if (age) parts.push(age)
  return parts.join(" · ")
}

/** Compact second-line detail for a pull row; age is last so it truncates first. */
export function pullDetail(pull: PullView, viewer: string, now: number = Date.now()): string {
  const author = pull.isMine && viewer ? viewer : pull.author
  return appendAge(
    [`${formatCount(pull.comments)}c`, `${formatCount(pull.reviews)}r`, authorLabel(author)],
    relativeAge(pull.updatedAt, now),
  )
}

/** Compact second-line detail for an issue row; age is last so it truncates first. */
export function issueDetail(issue: IssueView, viewer: string, maxLabels: number, now: number = Date.now()): string {
  const labels = issue.labels.slice(0, Math.max(0, maxLabels))
  const extra = issue.labels.length - labels.length
  const owner = issue.assignees.some((login) => viewerMatches(login, viewer)) ? "assigned" : authorLabel(issue.author)
  if (maxLabels <= 0) return appendAge([`${formatCount(issue.comments)}c`, owner], relativeAge(issue.updatedAt, now))
  const parts = [`${formatCount(issue.comments)}c`, ...labels]
  if (extra > 0) parts.push(`+${extra}`)
  parts.push(owner)
  return appendAge(parts, relativeAge(issue.updatedAt, now))
}
```

- [ ] **Step 4: Update `row.tsx` to use the shared formatters**

Change the import line:

```ts
import { authorLabel, ciColor, formatCount, mergeColor, type GlyphSet, type StatusColors } from "./format.js"
```

to:

```ts
import { ciColor, issueDetail, mergeColor, pullDetail, type GlyphSet, type StatusColors } from "./format.js"
```

Delete the local `pullDetailRest` function (lines 67–70), and replace its call in `PullRow`:

```tsx
{
  pullDetailRest(props.pull, props.viewer)
}
```

with:

```tsx
{
  pullDetail(props.pull, props.viewer)
}
```

Delete the local `issueDetailRest` and `viewerMatches` functions (lines 170–184), and replace the call in `IssueRow`:

```tsx
{
  issueDetailRest(props.issue, props.viewer, props.labels)
}
```

with:

```tsx
{
  issueDetail(props.issue, props.viewer, props.labels)
}
```

- [ ] **Step 5: Run tests and typecheck**

Run: `bun test test/tui-format.test.ts && bun run typecheck`
Expected: PASS — all formatter tests pass; no stale `authorLabel`/`formatCount` imports remain in `row.tsx`.

- [ ] **Step 6: Commit**

```bash
git add src/tui/format.ts src/tui/row.tsx test/tui-format.test.ts
git commit -m "feat(tui): show item age and share row detail formatting"
```

---

### Task 3: Snapshot freshness in sidebar and panel headers

**Files:**

- Modify: `src/tui/sidebar.tsx` (import list and `Header.subline`)
- Modify: `src/tui/panel.tsx` (import list and `PanelHeader.subline`)
- Test: `test/tui.test.tsx`, `test/tui-panel.test.tsx`

- [ ] **Step 1: Write the failing sidebar test**

Append inside the `describe("Sidebar states")` block in `test/tui.test.tsx`:

```ts
test("shows when the snapshot was fetched", async () => {
  const fake = fakeTui({
    summary: async () => summaryResponse({ fetchedAt: Date.now() - 6 * 60_000 }),
  })
  const app = await renderSidebar(fake)
  try {
    const frame = await app.waitForFrame((value) => value.includes("updated 6m ago"))
    expect(frame).toContain("main · 1 PRs · 1 issues · updated 6m ago")
  } finally {
    await app.dispose()
  }
})
```

- [ ] **Step 2: Write the failing panel test**

Append inside `describe("GithubPanel")` in `test/tui-panel.test.tsx`:

```ts
test("shows snapshot freshness in the panel header", async () => {
  const fake = fakeTui({
    summary: async () => summaryResponse({ fetchedAt: Date.now() - 2 * 60_000 }),
  })
  const app = await renderPanel(fake)
  try {
    const frame = await app.waitForFrame((value) => value.includes("updated 2m ago"))
    expect(frame).toContain("main · updated 2m ago")
  } finally {
    await app.dispose()
  }
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `bun test test/tui.test.tsx test/tui-panel.test.tsx`
Expected: FAIL — neither frame contains `updated ... ago`.

- [ ] **Step 4: Add the freshness cue to the sidebar header**

In `src/tui/sidebar.tsx`, add `updatedLabel` to the import from `./format.js`, then change the end of the `subline` memo:

```ts
if (remaining !== undefined && remaining < 200) parts.push(`${formatCount(remaining)} API left`)
return parts.join(" · ")
```

to:

```ts
if (remaining !== undefined && remaining < 200) parts.push(`${formatCount(remaining)} API left`)
const fetchedAt = props.summary().fetchedAt
if (summaryData && fetchedAt > 0) {
  const freshness = updatedLabel(fetchedAt)
  if (freshness) parts.push(freshness)
}
return parts.join(" · ")
```

- [ ] **Step 5: Add the freshness cue to the panel header**

In `src/tui/panel.tsx`, add `updatedLabel` to the import from `./format.js`, then change the end of the `PanelHeader` `subline` memo:

```ts
if (remaining !== undefined && remaining < 200) parts.push(`${formatCount(remaining)} API left`)
return parts.join(" · ")
```

to:

```ts
if (remaining !== undefined && remaining < 200) parts.push(`${formatCount(remaining)} API left`)
const fetchedAt = props.summary().fetchedAt
if (summaryData && fetchedAt > 0) {
  const freshness = updatedLabel(fetchedAt)
  if (freshness) parts.push(freshness)
}
return parts.join(" · ")
```

(The `summaryData` local already exists in that memo.)

- [ ] **Step 6: Run the tests to verify they pass**

Run: `bun test test/tui.test.tsx test/tui-panel.test.tsx`
Expected: PASS — both new assertions pass and existing substring assertions remain valid because the cue is appended.

- [ ] **Step 7: Commit**

```bash
git add src/tui/sidebar.tsx src/tui/panel.tsx test/tui.test.tsx test/tui-panel.test.tsx
git commit -m "feat(tui): show snapshot freshness in sidebar and panel"
```

---

### Task 4: Make "+N more" open the full-list panel

**Files:**

- Modify: `src/tui/row.tsx` (`MoreRow`)
- Modify: `src/tui/sidebar.tsx` (`PullRows`, `IssueRows`)
- Test: `test/tui.test.tsx`

- [ ] **Step 1: Write the failing test**

Append inside `describe("Sidebar states")` in `test/tui.test.tsx`:

```ts
test("opens the full-list panel from the more-count row", async () => {
  const fake = fakeTui({
    summary: async () =>
      summaryResponse({
        data: summaryData({
          pulls: [pullView({ number: 7 })],
          issues: [],
          totals: { pulls: 12, issues: 0 },
        }),
      }),
  })
  const app = await renderSidebar(fake)
  try {
    const frame = await app.waitForFrame((value) => value.includes("+ 11 more"))
    const line = frame.split("\n").findIndex((row) => row.includes("+ 11 more"))
    await app.mockMouse.click(4, line)
    await app.waitFor(() => fake.calls.panelOpen.length === 1)
    expect(fake.calls.panelOpen[0]).toEqual({ name: "github", options: undefined })
  } finally {
    await app.dispose()
  }
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/tui.test.tsx -t "opens the full-list panel from the more-count row"`
Expected: FAIL — `panelOpen` stays empty because the row is inert.

- [ ] **Step 3: Add the activation handler to `MoreRow`**

Replace `MoreRow` in `src/tui/row.tsx` with:

```tsx
export function MoreRow(props: {
  readonly context: Context
  readonly label: string
  readonly onActivate?: () => void
}) {
  return (
    <text
      fg={props.context.theme.text.muted}
      wrapMode="none"
      truncate
      onMouseUp={(event: MouseLike) => {
        if (event.button !== 0 || !props.onActivate) return
        props.onActivate()
      }}
    >
      {props.label}
    </text>
  )
}
```

- [ ] **Step 4: Wire the callback in the sidebar**

In both `PullRows` and `IssueRows` in `src/tui/sidebar.tsx`, add the `onActivate` prop to `<MoreRow>`.

For pulls:

```tsx
<MoreRow
  context={props.context}
  label={`+ ${formatCount(moreCount(props.data.totals.pulls, props.data.pulls.length))} more`}
  onActivate={() => openGithubPanel(props.context)}
/>
```

For issues:

```tsx
<MoreRow
  context={props.context}
  label={`+ ${formatCount(moreCount(props.data.totals.issues, props.data.issues.length))} more`}
  onActivate={() => openGithubPanel(props.context)}
/>
```

`openGithubPanel` is already imported from `./panel.js` at the top of `sidebar.tsx`.

- [ ] **Step 5: Run the test to verify it passes**

Run: `bun test test/tui.test.tsx`
Expected: PASS — the new click test and all existing sidebar tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/tui/row.tsx src/tui/sidebar.tsx test/tui.test.tsx
git commit -m "feat(tui): open the panel from the more-count row"
```

---

### Task 5: Disable marquee scrolling in the wide panel

**Files:**

- Modify: `src/tui/marquee.tsx` (pure helper, `scroll` prop, `Show` branches)
- Modify: `src/tui/row.tsx` (`scrollTitle` prop, forwarded twice)
- Modify: `src/tui/panel.tsx` (`scrollTitle={false}` at both row call sites)
- Test: `test/marquee.test.ts` (new), `test/tui-panel.test.tsx`

- [ ] **Step 1: Write the failing pure tests**

Create `test/marquee.test.ts` with:

```ts
import { describe, expect, test } from "bun:test"
import { marqueeWindow } from "../src/tui/marquee"

describe("marqueeWindow", () => {
  const text = "abcdefghij"

  test("returns the full text when idle or short", () => {
    expect(marqueeWindow(text, false, 4, 4)).toBe(text)
    expect(marqueeWindow("abc", true, 2, 4)).toBe("abc")
  })

  test("slices a scrolling window at the offset and wraps", () => {
    expect(marqueeWindow(text, true, 0, 4)).toBe("abcd")
    expect(marqueeWindow(text, true, 2, 4)).toBe("cdef")
    expect(marqueeWindow(text, true, 13, 4)).toBe("abcd")
  })
})
```

- [ ] **Step 2: Write the failing panel render test**

Append inside `describe("GithubPanel")` in `test/tui-panel.test.tsx`:

```ts
test("renders long panel titles in full instead of scrolling them", async () => {
  const title = "x".repeat(80)
  const fake = fakeTui({
    summary: async () =>
      summaryResponse({ data: summaryData({ pulls: [pullView({ number: 7, title })], issues: [] }) }),
  })
  const app = await renderPanel(fake)
  try {
    const frame = await app.waitForFrame((value) => value.includes("GitHub"))
    expect(frame).toContain(`#7 ${title}`)
  } finally {
    await app.dispose()
  }
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `bun test test/marquee.test.ts test/tui-panel.test.tsx`
Expected: FAIL — `marqueeWindow is not a function`.

- [ ] **Step 4: Implement `marqueeWindow` and the `scroll` opt-out**

Replace the entire contents of `src/tui/marquee.tsx` with:

```tsx
/** @jsxImportSource @opentui/solid */
import { Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import type { RGBA } from "@opentui/core"

/** Window of text shown at a given scroll offset; exported for tests. */
export function marqueeWindow(text: string, hovered: boolean, offset: number, width: number): string {
  if (!hovered || text.length <= width) return text
  const padded = text + "   " + text
  const start = offset % (text.length + 3)
  return padded.slice(start, start + width)
}

/**
 * A line of text that scrolls like a marquee on mouse hover when it is longer
 * than the available width. Short text renders as-is with no ellipsis.
 *
 * Set `scroll={false}` for wide surfaces (the full-list panel): the full title
 * is rendered directly, with no hover handlers or interval.
 */
export function Marquee(props: {
  readonly text: string
  readonly fg?: RGBA
  /** Available width in cells. Defaults to a conservative sidebar width. */
  readonly width?: number
  /** Disable hover scrolling; render the whole title. Defaults to true. */
  readonly scroll?: boolean
}) {
  const [hovered, setHovered] = createSignal(false)
  const [offset, setOffset] = createSignal(0)
  const scrolling = () => props.scroll !== false
  const width = props.width ?? 32

  const scroll = createMemo(() => (scrolling() ? marqueeWindow(props.text, hovered(), offset(), width) : props.text))

  createEffect(() => {
    if (!scrolling() || !hovered()) {
      setOffset(0)
      return
    }
    const text = props.text
    if (text.length <= width) return
    const handle = setInterval(() => {
      setOffset((current) => (current + 1) % (text.length + 3))
    }, 120)
    onCleanup(() => clearInterval(handle))
  })

  return (
    <Show
      when={scrolling()}
      fallback={
        <text wrapMode="none" {...(props.fg ? { fg: props.fg } : {})}>
          {props.text}
        </text>
      }
    >
      <text
        wrapMode="none"
        {...(props.fg ? { fg: props.fg } : {})}
        onMouseOver={() => setHovered(true)}
        onMouseOut={() => setHovered(false)}
      >
        {scroll()}
      </text>
    </Show>
  )
}
```

- [ ] **Step 5: Forward `scrollTitle` through the shared rows**

In `src/tui/row.tsx`, add to both `PullRow` and `IssueRow` prop interfaces:

```ts
  readonly scrollTitle?: boolean
```

and change both `<Marquee>` elements from:

```tsx
<Marquee text={`#${props.pull.number} ${props.pull.title}`} fg={theme.hue.accent[500]} />
```

to:

```tsx
<Marquee text={`#${props.pull.number} ${props.pull.title}`} fg={theme.hue.accent[500]} scroll={props.scrollTitle} />
```

and equivalently for the issue row (`props.issue.number`, `props.issue.title`).

- [ ] **Step 6: Disable scrolling at both panel row call sites**

In `src/tui/panel.tsx`, add `scrollTitle={false}` to the `<IssueRow>` and `<PullRow>` elements inside `PanelSections` (around lines 598 and 616). Each element should include:

```tsx
                        scrollTitle={false}
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `bun test test/marquee.test.ts test/tui-panel.test.tsx test/tui.test.tsx`
Expected: PASS — the pure helper matches, the long title renders in full, and the sidebar marquee tests still pass.

- [ ] **Step 8: Commit**

```bash
git add src/tui/marquee.tsx src/tui/row.tsx src/tui/panel.tsx test/marquee.test.ts test/tui-panel.test.tsx
git commit -m "fix(tui): stop panel titles from shrinking on hover"
```

---

### Task 6: Screenshots and final verification

**Files:**

- Docs: `docs/sidebar.png`, `docs/panel.png` (conditional)

- [ ] **Step 1: Check whether a real host is available**

```bash
command -v opencode && test -n "$GH_TOKEN" && echo HOST_READY || echo HOST_UNAVAILABLE
```

Expected: either `HOST_READY` or `HOST_UNAVAILABLE`. This environment may not have an authenticated OpenCode host.

- [ ] **Step 2: Regenerate the captures when `HOST_READY`**

In a repository with open PRs and issues, start OpenCode with this plugin loaded, open a root session, and capture:

- `docs/sidebar.png` — the GitHub sidebar section with the current UI (no section rules, `▼`/`▶` chevrons, accent-colored titles, colored CI/merge detail, no empty section).
- `docs/panel.png` — the panel opened with `ctrl+shift+g`, showing full titles and the `mine [all] ↻ ✕` header.

Verify both files are PNGs:

```bash
file docs/sidebar.png docs/panel.png
```

Expected: PNG image data for both.

- [ ] **Step 3: If `HOST_UNAVAILABLE`, record the follow-up**

Do not fabricate screenshots. Leave the existing images unchanged and report in the final summary that regeneration must be run on an authenticated host.

- [ ] **Step 4: Run the full verification suite**

```bash
bun run check && bun run pack:check
```

Expected: format clean; oxlint may print the existing warnings but no errors; `tsc --noEmit` clean; `bun run build && bun test` passes all tests (the count increases by the new formatter, marquee, sidebar, and panel tests); pack check passes.

- [ ] **Step 5: Confirm the working tree**

```bash
git status --short --branch
```

Expected: clean working tree on `main`; if screenshots were regenerated, commit them first:

```bash
git add docs/sidebar.png docs/panel.png
git commit -m "docs: refresh sidebar and panel screenshots"
```

---

## Self-review notes

- Spec coverage: Task 1 → §1; Task 2 → §2; Task 3 → §3; Task 4 → §4; Task 5 → §5; Task 6 → §6 and verification.
- Type consistency: `timeAgo`, `relativeAge`, `updatedLabel`, `pullDetail(pull, viewer, now?)`, `issueDetail(issue, viewer, maxLabels, now?)`, `marqueeWindow`, `Marquee.scroll`, `PullRow.scrollTitle`, `IssueRow.scrollTitle`, `MoreRow.onActivate` are each defined once and used with the same names everywhere.
- No placeholders: every step contains exact code or exact commands.
