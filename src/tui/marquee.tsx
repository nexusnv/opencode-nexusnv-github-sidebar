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
