import { afterEach, describe, expect, it, vi } from 'vitest'

import { ZoomSelect } from '../src/dashboard/chart-zoom'
import { actAsync, render } from './react-render'

// The plot starts at 0 and is 300 px wide, so the four points sit at 0, 100, 200 and 300.
vi.mock('recharts', () => ({ usePlotArea: () => ({ x: 0, y: 10, width: 300, height: 100 }) }))

afterEach(() => {
  vi.useRealTimers()
})

const TIMES = [10, 20, 30, 40]

async function mount({ slots = false, offered = true } = {}) {
  const onZoom = vi.fn()
  const { container } = await render(
    <ZoomSelect times={TIMES} formatTime={String} slots={slots} onZoom={offered ? onZoom : undefined}>
      {(probe) => (
        <div>
          {probe}
          <span className="analytik-note">note</span>
        </div>
      )}
    </ZoomSelect>,
  )
  const zoom = container.querySelector<HTMLElement>('.analytik-zoom')
  if (zoom) Object.assign(zoom, { hasPointerCapture: () => false, setPointerCapture: () => undefined })
  return { container, zoom, onZoom }
}

const fire = (target: Element | null, type: string, clientX = 0, init: PointerEventInit = {}) =>
  actAsync(() =>
    target?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY: 0, pointerType: 'mouse', ...init }),
    ),
  )
const keydown = (target: Element | null, name: string, shiftKey = false) =>
  actAsync(() => target?.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true })))
const shade = (container: Element) => container.querySelector<HTMLElement>('.analytik-zoom-selection')
const touch = { pointerType: 'touch' }

describe('ZoomSelect', () => {
  it('draws only the chart when zooming is not offered', async () => {
    const { container, zoom } = await mount({ offered: false })
    expect(zoom).toBeNull()
    expect(container.textContent).toBe('note')
  })

  it('picks the buckets a mouse drags over, and shades them', async () => {
    const { container, zoom, onZoom } = await mount()
    await fire(zoom, 'pointerdown', 100)
    await fire(zoom, 'pointermove', 102)
    expect(shade(container)).toBeNull()
    await fire(zoom, 'pointermove', 205)
    expect(shade(container)?.style.width).not.toBe('')
    await fire(zoom, 'pointerup', 205)
    expect(onZoom).toHaveBeenCalledExactlyOnceWith(20, 40)
    expect(shade(container)).toBeNull()
  })

  it('takes a drag in either direction, up to the end, with a slot for each bar', async () => {
    const { zoom, onZoom } = await mount({ slots: true })
    await fire(zoom, 'pointerdown', 290)
    await fire(zoom, 'pointermove', 80)
    await fire(zoom, 'pointerup', 80)
    expect(onZoom).toHaveBeenCalledExactlyOnceWith(20, undefined)
  })

  it('does nothing for a click, another button, a note or a move without a press', async () => {
    const { container, zoom, onZoom } = await mount()
    await fire(zoom, 'pointermove', 250)
    await fire(zoom, 'pointerdown', 100)
    await fire(zoom, 'pointerup', 100)
    await fire(zoom, 'pointerdown', 100, { button: 2 })
    await fire(zoom, 'pointermove', 250)
    await fire(container.querySelector('.analytik-note'), 'pointerdown', 100)
    await fire(zoom, 'pointermove', 250)
    await fire(zoom, 'pointerup', 250)
    expect(onZoom).not.toHaveBeenCalled()
  })

  it('selects with a finger only after it rests; a swipe scrolls instead', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { container, zoom, onZoom } = await mount()
    const scroll = () => {
      const event = new Event('touchmove', { bubbles: true, cancelable: true })
      zoom?.dispatchEvent(event)
      return event.defaultPrevented
    }
    await fire(zoom, 'pointerdown', 0, touch)
    await fire(zoom, 'pointermove', 2, touch)
    await fire(zoom, 'pointermove', 120, touch)
    await actAsync(() => vi.advanceTimersByTime(500))
    expect(shade(container)).toBeNull()
    expect(scroll()).toBe(false)

    await fire(zoom, 'pointerdown', 100, touch)
    await actAsync(() => vi.advanceTimersByTime(400))
    expect(shade(container)).not.toBeNull()
    expect(scroll()).toBe(true)
    await fire(zoom, 'contextmenu')
    await fire(zoom, 'pointermove', 300, touch)
    await fire(zoom, 'pointerup', 300, touch)
    expect(onZoom).toHaveBeenCalledExactlyOnceWith(20, undefined)
  })

  it('drops the selection when the browser takes the pointer away', async () => {
    const { container, zoom, onZoom } = await mount()
    await fire(zoom, 'pointerdown', 0)
    await fire(zoom, 'pointermove', 200)
    await fire(zoom, 'pointercancel')
    expect(shade(container)).toBeNull()
    expect(onZoom).not.toHaveBeenCalled()
  })

  it('starts Shift and arrows where the plain arrows left the cursor', async () => {
    const { zoom, onZoom } = await mount()
    await keydown(zoom, 'ArrowRight')
    await keydown(zoom, 'ArrowRight')
    await keydown(zoom, 'ArrowLeft', true)
    await keydown(zoom, 'Enter')
    expect(onZoom).toHaveBeenCalledExactlyOnceWith(20, 40)
  })

  it('forgets the selection on a plain arrow, and ignores other keys', async () => {
    const { container, zoom, onZoom } = await mount()
    await keydown(zoom, 'ArrowRight', true)
    await keydown(zoom, 'ArrowRight')
    await keydown(zoom, 'a')
    await keydown(zoom, 'Escape')
    await keydown(zoom, 'Enter')
    expect(shade(container)).toBeNull()
    expect(onZoom).not.toHaveBeenCalled()
  })
})
