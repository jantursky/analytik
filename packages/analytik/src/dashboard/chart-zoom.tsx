// Drag, long press or Shift + arrows over a chart to pick a range of its buckets. Loaded with chart-plot.
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import { usePlotArea } from 'recharts'

import { t } from './i18n'

/** How long a finger rests before a swipe selects instead of scrolling the page. */
const LONG_PRESS_MS = 400
/** A finger that moves further than this before the long press is done is scrolling. */
const SLOP_PX = 8

export interface PlotBox {
  x: number
  y: number
  width: number
  height: number
}

/** Goes inside the chart and keeps the plot's place, for turning pointer positions into buckets. */
export function PlotBoxProbe({ boxRef }: { boxRef: RefObject<PlotBox | undefined> }) {
  const area = usePlotArea()
  useEffect(() => {
    boxRef.current = area
  })
  return null
}

export interface ZoomSelectProps {
  /** Every bucket start, in order. */
  times: number[]
  formatTime: (ts: number) => string
  /** Bars fill a slot each; lines put their first and last point on the plot's edges. */
  slots: boolean
  /** The picked range: the first bucket's start and the start of the one after the last, if any. */
  onZoom?: (from: number, to: number | undefined) => void
  children: (probe: ReactNode) => ReactNode
}

interface Selection {
  from: number
  to: number
}

export function ZoomSelect({ times, formatTime, slots, onZoom, children }: ZoomSelectProps) {
  const root = useRef<HTMLDivElement>(null)
  const box = useRef<PlotBox | undefined>(undefined)
  const [selection, setSelection] = useState<Selection & { box: PlotBox | undefined }>()
  // Read by handlers, which may run again before the state has rendered.
  const picked = useRef<Selection>(undefined)
  const cursor = useRef(0)
  const press = useRef<{ x: number; y: number; index: number; timer?: ReturnType<typeof setTimeout> }>(undefined)
  const last = times.length - 1

  const select = (next: Selection | undefined): void => {
    picked.current = next
    setSelection(next && { ...next, box: box.current })
  }
  const cancel = (): void => {
    clearTimeout(press.current?.timer)
    press.current = undefined
    select(undefined)
  }
  useEffect(() => () => clearTimeout(press.current?.timer), [])

  // A touch that is selecting must not scroll the page; only a listener that is not passive can say so.
  useEffect(() => {
    const element = root.current
    if (!element) return
    const hold = (event: TouchEvent): void => {
      if (picked.current) event.preventDefault()
    }
    element.addEventListener('touchmove', hold, { passive: false })
    return () => element.removeEventListener('touchmove', hold)
  }, [])

  if (!onZoom) return children(null)

  const indexAt = (clientX: number): number => {
    const left = root.current?.getBoundingClientRect().left ?? 0
    const area = box.current
    const share = area?.width ? (clientX - left - area.x) / area.width : 0
    const index = slots ? Math.floor(share * times.length) : Math.round(share * last)
    return Math.min(last, Math.max(0, index))
  }
  const apply = ({ from, to }: Selection): void => {
    const start = times[Math.min(from, to)]
    if (start !== undefined) onZoom(start, times[Math.max(from, to) + 1])
  }

  const down = (event: PointerEvent): void => {
    if (event.button !== 0 || (event.target as Element).closest('.analytik-note')) return
    const index = indexAt(event.clientX)
    const touch = event.pointerType === 'touch'
    press.current = { x: event.clientX, y: event.clientY, index }
    if (touch) press.current.timer = setTimeout(() => select({ from: index, to: index }), LONG_PRESS_MS)
  }
  const move = (event: PointerEvent): void => {
    const start = press.current
    if (!start) return
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y)
    if (event.pointerType === 'touch' && !picked.current) {
      if (moved > SLOP_PX) cancel()
      return
    }
    if (!picked.current && moved <= SLOP_PX) return
    // Keeps the drag when the pointer leaves the plot, and keeps it from selecting text.
    const element = event.currentTarget
    if (!element.hasPointerCapture(event.pointerId)) element.setPointerCapture(event.pointerId)
    select({ from: start.index, to: indexAt(event.clientX) })
  }
  const up = (): void => {
    const range = picked.current
    cancel()
    if (range && range.from !== range.to) apply(range)
  }
  const key = (event: KeyboardEvent): void => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step) {
      const from = picked.current?.from ?? cursor.current
      const to = Math.min(last, Math.max(0, (picked.current?.to ?? cursor.current) + step))
      if (event.shiftKey) select({ from, to })
      else select(undefined)
      cursor.current = to
    } else if (event.key === 'Enter' && picked.current) {
      event.preventDefault()
      const range = picked.current
      cancel()
      apply(range)
    } else if (event.key === 'Escape' && picked.current) {
      event.preventDefault()
      cancel()
    }
  }

  const area = selection?.box
  const low = selection ? Math.min(selection.from, selection.to) : 0
  const high = selection ? Math.max(selection.from, selection.to) : 0
  // The share of the plot before the selection and the share it covers.
  const edge = (index: number): number =>
    slots ? index / times.length : Math.min(1, Math.max(0, (index - 0.5) / Math.max(1, last)))

  return (
    <div
      ref={root}
      className="analytik-zoom"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onKeyDown={key}
      onContextMenu={(event) => picked.current && event.preventDefault()}
    >
      {children(<PlotBoxProbe boxRef={box} />)}
      {selection && area && (
        <span
          className="analytik-zoom-selection"
          aria-hidden="true"
          style={{
            left: area.x + area.width * edge(low),
            width: area.width * (edge(high + 1) - edge(low)),
            top: area.y,
            height: area.height,
          }}
        />
      )}
      <span className="analytik-sr-only" aria-live="polite">
        {selection &&
          t('Selected {from} to {to}. Press Enter to zoom.', {
            from: formatTime(times[low] ?? 0),
            to: formatTime(times[high] ?? 0),
          })}
      </span>
    </div>
  )
}
