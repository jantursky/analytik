import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { key, render, settled } from './react-render'

async function open() {
  const api = fakeApi()
  api.state.preferences = { layout: [{ id: 'heatmap', wide: true }] }
  const view = await render(<Dashboard api="/api" fetcher={api.fetcher} siteId="site_1" />)
  await settled()
  return { ...view, api }
}

const cell = (container: Element, day: number, hour: number) =>
  container.querySelector<HTMLElement>(`[data-day="${day}"][data-hour="${hour}"]`)

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('Busiest hours block', () => {
  it('draws seven weekdays by 24 hours, marks the busiest slot and names it in text', async () => {
    const { container } = await open()
    const grid = await waitFor(() => container.querySelector('[role="grid"]'))
    expect(grid.getAttribute('aria-label')).toBe('Visitors by weekday and hour')
    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(7 * 24)
    expect(container.querySelectorAll('[role="rowheader"]')).toHaveLength(7)
    const peak = container.querySelectorAll('[data-peak]')
    expect(peak).toHaveLength(1)
    expect(peak[0]).toBe(cell(container, 1, 14))
    expect(container.textContent).toContain('Busiest: Tuesday 14:00, 12 visitors. Times are in UTC.')
  })

  it('gives each cell a label with the weekday, the hour and the count', async () => {
    const { container } = await open()
    await waitFor(() => container.querySelector('[role="grid"]'))
    expect(cell(container, 1, 14)?.getAttribute('aria-label')).toBe('Tuesday 14:00, 12 visitors')
    expect(cell(container, 0, 3)?.getAttribute('aria-label')).toBe('Monday 03:00, 0 visitors')
  })

  it('starts on the busiest cell and moves between cells with the arrow keys', async () => {
    const { container } = await open()
    await waitFor(() => container.querySelector('[role="grid"]'))
    expect(cell(container, 1, 14)?.tabIndex).toBe(0)
    expect(container.querySelectorAll('[role="gridcell"][tabindex="0"]')).toHaveLength(1)

    cell(container, 1, 14)?.focus()
    await key(document.activeElement, 'ArrowRight')
    expect(document.activeElement).toBe(cell(container, 1, 15))
    await key(document.activeElement, 'ArrowDown')
    expect(document.activeElement).toBe(cell(container, 2, 15))
    await key(document.activeElement, 'Home')
    expect(document.activeElement).toBe(cell(container, 2, 0))
    await key(document.activeElement, 'ArrowLeft')
    expect(document.activeElement).toBe(cell(container, 2, 0))
    await key(document.activeElement, 'End')
    expect(document.activeElement).toBe(cell(container, 2, 23))
    await key(document.activeElement, 'ArrowUp')
    await key(document.activeElement, 'ArrowUp')
    await key(document.activeElement, 'ArrowUp')
    expect(document.activeElement).toBe(cell(container, 0, 23))
    expect(container.querySelectorAll('[role="gridcell"][tabindex="0"]')).toHaveLength(1)
  })

  it('says so when nobody visited', async () => {
    const api = fakeApi()
    api.state.heatmap = { ...api.state.heatmap, cells: api.state.heatmap.cells.map((row) => row.map(() => 0)) }
    api.state.preferences = { layout: [{ id: 'heatmap', wide: true }] }
    const { container } = await render(<Dashboard api="/api" fetcher={api.fetcher} siteId="site_1" />)
    await settled()
    await waitFor(() => container.querySelector('[role="grid"]'))
    expect(container.querySelectorAll('[data-peak]')).toHaveLength(0)
    expect(container.textContent).toContain('No visitors in this period.')
  })
})
