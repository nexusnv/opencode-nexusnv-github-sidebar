import type { RGBA } from "@opentui/core"
import { CI_META } from "../shared/status.js"
import type { Ci, Glyphs, IssueView, LaunchKind, Merge, PullView, SectionName, SummaryStatus } from "../shared/types.js"

export interface GlyphSet {
  readonly branch: string
  readonly linked: string
  readonly unlinked: string
  readonly refresh: string
  readonly busy: string
  readonly browser: string
  readonly panel: string
  readonly down: string
  readonly right: string
  readonly ci: Readonly<Record<Ci, string>>
}

/**
 * Feedback colors keyed by the rollup / merge state, used to color CI and
 * merge status so a glance at a row conveys whether it is healthy.
 */
export interface StatusColors {
  readonly success: RGBA
  readonly error: RGBA
  readonly warning: RGBA
  readonly info: RGBA
  readonly faint: RGBA
}

/** Color a CI rollup state: pass is green, fail is red, running/waiting is amber. */
export function ciColor(ci: Ci, colors: StatusColors): RGBA {
  switch (ci) {
    case "pass":
      return colors.success
    case "fail":
      return colors.error
    case "run":
    case "wait":
      return colors.warning
    case "none":
    case "unknown":
      return colors.faint
  }
}

/** Color a merge state: ready/mergeable is green, blocked/conflict/changes is red. */
export function mergeColor(merge: Merge, colors: StatusColors): RGBA {
  switch (merge) {
    case "ready":
    case "mergeable":
      return colors.success
    case "blocked":
    case "conflict":
    case "changes":
      return colors.error
    case "behind":
    case "unstable":
    case "review":
      return colors.warning
    case "draft":
    case "hooks":
    case "unknown":
      return colors.faint
  }
}

const ASCII_CI: Readonly<Record<Ci, string>> = {
  pass: CI_META.pass.ascii,
  fail: CI_META.fail.ascii,
  run: CI_META.run.ascii,
  wait: CI_META.wait.ascii,
  none: CI_META.none.ascii,
  unknown: CI_META.unknown.ascii,
}

const UNICODE_CI: Readonly<Record<Ci, string>> = {
  pass: CI_META.pass.glyph,
  fail: CI_META.fail.glyph,
  run: CI_META.run.glyph,
  wait: CI_META.wait.glyph,
  none: CI_META.none.glyph,
  unknown: CI_META.unknown.glyph,
}

export function glyphSet(mode: Glyphs): GlyphSet {
  if (mode === "ascii") {
    return {
      branch: "*",
      linked: "o",
      unlinked: "+",
      refresh: "r",
      busy: "...",
      browser: "b",
      panel: "P",
      down: "v",
      right: ">",
      ci: ASCII_CI,
    }
  }
  return {
    branch: "◆",
    linked: "●",
    unlinked: "+",
    refresh: "↻",
    busy: "…",
    browser: "↗",
    panel: "▤",
    down: "▼",
    right: "▶",
    ci: UNICODE_CI,
  }
}

export function linkedKey(kind: LaunchKind, number: number): string {
  return `${kind}/${number}`
}

/**
 * Leading row marker: current branch PR, linked root session, or unlinked.
 * Markers are hidden when actions are off because primary click is read-only.
 */
export function rowMarker(options: {
  readonly number: number
  readonly branchNumber: number | undefined
  readonly linked: boolean
  readonly actionsEnabled: boolean
  readonly glyphs: GlyphSet
}): string {
  if (options.branchNumber === options.number) return options.glyphs.branch
  if (!options.actionsEnabled) return " "
  return options.linked ? options.glyphs.linked : options.glyphs.unlinked
}

export function formatCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0"
  return Math.trunc(value).toLocaleString("en-US")
}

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

export function moreCount(total: number, shown: number): number {
  if (!Number.isFinite(total) || !Number.isFinite(shown)) return 0
  return Math.max(0, Math.trunc(total) - Math.trunc(shown))
}

export function sectionTitle(options: {
  readonly section: SectionName
  readonly total: number
  readonly collapsed: boolean
  readonly totals: boolean
  readonly glyphs: GlyphSet
}): string {
  const chevron = options.collapsed ? options.glyphs.right : options.glyphs.down
  const label = options.section === "pulls" ? "Pull requests" : "Issues"
  return options.totals ? `${chevron} ${label} (${formatCount(options.total)})` : `${chevron} ${label}`
}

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

export function issueStatusText(options: {
  readonly status: SummaryStatus
  readonly message: string
  readonly retryAt: string
}): string {
  if (options.status === "no-auth") return "GitHub token not set · /connect"
  if (options.status === "unauthorized") return "GitHub token invalid · /connect"
  if (options.status === "not-found") return "Repository not found or no access"
  if (options.status === "rate-limited") {
    const retry = formatRetryAt(options.retryAt)
    return retry ? `Rate limited · retry ${retry}` : "Rate limited"
  }
  if (options.status === "network") return "GitHub is unreachable · retry"
  if (options.status === "no-git") return "Not a git repository"
  if (options.status === "no-remote") return "No git remote"
  if (options.status === "unsupported-host") return "Not a GitHub repository"
  if (options.status === "disabled") return ""
  return options.message.trim() || "GitHub request failed"
}

export function formatRetryAt(value: string): string {
  if (!value) return ""
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  try {
    return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date)
  } catch {
    return ""
  }
}

export function sessionTitle(kind: LaunchKind, number: number, title: string): string {
  const prefix = kind === "pull" ? "PR" : "Issue"
  const clean = title.replace(/\s+/g, " ").trim()
  const clipped = clean.length > 60 ? `${clean.slice(0, 57)}...` : clean
  return clipped ? `${prefix} #${number} · ${clipped}` : `${prefix} #${number}`
}

export function branchLabel(branch: string): string {
  return branch.trim() || "detached"
}
