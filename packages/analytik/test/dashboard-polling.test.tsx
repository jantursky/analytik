import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { pageUrl } from '../src/dashboard/copy-id'
import { usePolling } from '../src/dashboard/data'
import { render } from './react-render'

function Probe({ poll, signature }: { poll: () => void; signature: string }) {
  usePolling(poll, signature, 1000, 4000)
  return null
}

let visibility: DocumentVisibilityState = 'visible'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})

afterEach(() => {
  vi.useRealTimers()
  visibility = 'visible'
})

describe('usePolling', () => {
  it('waits longer after each quiet poll, up to the maximum', async () => {
    const poll = vi.fn()
    await render(<Probe poll={poll} signature="a" />)
    vi.advanceTimersByTime(1000)
    expect(poll).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2000)
    expect(poll).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(3999)
    expect(poll).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1)
    expect(poll).toHaveBeenCalledTimes(3)
  })

  it('does not poll a hidden tab, and polls at once when the tab comes back', async () => {
    const poll = vi.fn()
    await render(<Probe poll={poll} signature="a" />)
    visibility = 'hidden'
    vi.advanceTimersByTime(5000)
    expect(poll).not.toHaveBeenCalled()

    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(poll).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(poll).toHaveBeenCalledTimes(2)
  })

  it('starts over at the short wait when the answer changes', async () => {
    const poll = vi.fn()
    const view = await render(<Probe poll={poll} signature="a" />)
    vi.advanceTimersByTime(1000)
    vi.advanceTimersByTime(2000)
    expect(poll).toHaveBeenCalledTimes(2)
    await view.rerender(<Probe poll={poll} signature="b" />)
    vi.advanceTimersByTime(1000)
    expect(poll).toHaveBeenCalledTimes(3)
  })
})

describe('pageUrl', () => {
  it('gives the full address of a page path on the domain', () => {
    expect(pageUrl('example.com', '/pricing')).toBe('https://example.com/pricing')
  })

  it('keeps an address that is already full, and gives nothing for other targets', () => {
    expect(pageUrl('example.com', 'https://other.org/a')).toBe('https://other.org/a')
    expect(pageUrl('example.com', 'ftp://files.example.com')).toBeNull()
    expect(pageUrl('example.com', 'pricing')).toBeNull()
    expect(pageUrl('example.com', '')).toBeNull()
    expect(pageUrl('example.com', null)).toBeNull()
  })
})
