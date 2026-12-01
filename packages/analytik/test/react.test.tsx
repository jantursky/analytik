import { useEffect } from 'react'
import { describe, expect, it, type Mock, vi } from 'vitest'

import { renderToString } from 'react-dom/server'

import {
  AnalytikProvider,
  TrackClick,
  useAnalytik,
  useConsent,
  useTrackEvent,
  useTrackPageviews,
  useTrackVisible,
} from '../src/react/index'
import type { Analytik } from '../src/tracker/types'
import { click, render } from './react-render'
import { captureWire } from './tracker-harness'

const wire = captureWire('https://app.example.com/home')

function fakeClient(): { [K in keyof Analytik]: Mock<Analytik[K]> } {
  return {
    track: vi.fn(),
    revenue: vi.fn(),
    identify: vi.fn(),
    pageview: vi.fn(),
    attribution: vi.fn(() => Promise.resolve(null)),
    consent: vi.fn(),
    withdrawConsent: vi.fn(),
    optOut: vi.fn(),
    optIn: vi.fn(),
  }
}

function Signup() {
  const analytik = useAnalytik()
  return (
    <button type="button" onClick={() => analytik.track('signup', { plan: 'pro' })}>
      Sign up
    </button>
  )
}

describe('AnalytikProvider', () => {
  it('creates a client from options, queues calls made before it exists, destroys it on unmount', async () => {
    const early: { ids?: Promise<unknown> } = {}
    function Early() {
      const analytik = useAnalytik()
      // Child effects run before the provider's, so this call is queued.
      useEffect(() => {
        early.ids = analytik.attribution()
      }, [analytik])
      return null
    }
    wire.respond('/attribution', () => Response.json({ visitorId: 'v', sessionId: 's' }))
    const view = await render(
      <AnalytikProvider site="app" api="https://stats.example.net/api" requireInteraction={false}>
        <Early />
        <Signup />
      </AnalytikProvider>,
    )
    expect(await early.ids).toEqual({ analytik_visitor_id: 'v', analytik_session_id: 's', analytik_site_id: 'app' })
    await click(view.container.querySelector('button'))
    const events = (await wire.sent()).filter((s) => s.url.endsWith('/event'))
    expect(events.map((s) => [s.body.t, s.body.n, s.body.p])).toEqual([
      ['pageview', undefined, undefined],
      ['goal', 'signup', { plan: 'pro' }],
    ])
    await view.unmount()
    wire.clear()
    history.pushState({}, '', '/after-unmount')
    expect(await wire.sent()).toEqual([])
  })

  it('queues method calls of every kind until the client exists', async () => {
    const calls: string[] = []
    function Calls() {
      const a = useAnalytik()
      if (!calls.length) {
        calls.push('done')
        a.revenue('order', 5)
        a.identify({ userId: 'u' })
        a.consent()
        a.withdrawConsent()
        a.optOut()
        a.optIn()
        a.pageview()
      }
      return null
    }
    await render(
      <AnalytikProvider site="app" api="/api" requireInteraction={false} autoPageviews={false}>
        <Calls />
      </AnalytikProvider>,
    )
    expect(await wire.types()).toEqual(['revenue', 'pageview'])
  })

  it('uses a client passed in', async () => {
    const client = fakeClient()
    const view = await render(
      <AnalytikProvider client={client}>
        <Signup />
      </AnalytikProvider>,
    )
    await click(view.container.querySelector('button'))
    expect(client.track).toHaveBeenCalledWith('signup', { plan: 'pro' })
    expect(await wire.sent()).toEqual([])
  })

  it('gives a no-op client outside a provider', async () => {
    const view = await render(<Signup />)
    await click(view.container.querySelector('button'))
    expect(await wire.sent()).toEqual([])
  })
})

describe('useTrackPageviews', () => {
  function Router({ location }: { location?: Parameters<typeof useTrackPageviews>[0] }) {
    useTrackPageviews(location)
    return null
  }

  it('records a pageview whenever the router location changes', async () => {
    const client = fakeClient()
    const view = await render(
      <AnalytikProvider client={client}>
        <Router location={{ pathname: '/a', search: '?x=1' }} />
      </AnalytikProvider>,
    )
    await view.rerender(
      <AnalytikProvider client={client}>
        <Router location={{ pathname: '/a', search: '?x=1' }} />
      </AnalytikProvider>,
    )
    expect(client.pageview).toHaveBeenCalledTimes(1)
    for (const location of [
      { pathname: '/b', search: { page: 2 } },
      { pathname: '/b', href: '/b?page=3' },
      '/c',
      { pathname: '/c' },
    ]) {
      await view.rerender(
        <AnalytikProvider client={client}>
          <Router location={location} />
        </AnalytikProvider>,
      )
    }
    expect(client.pageview).toHaveBeenCalledTimes(5)
  })

  it('follows History API navigation without a location', async () => {
    const client = fakeClient()
    const view = await render(
      <AnalytikProvider client={client}>
        <Router />
      </AnalytikProvider>,
    )
    history.pushState({}, '', '/next')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(client.pageview).toHaveBeenCalledTimes(3)
    await view.unmount()
    history.pushState({}, '', '/later')
    expect(client.pageview).toHaveBeenCalledTimes(3)
  })

  it('does not double count next to automatic pageviews', async () => {
    await render(
      <AnalytikProvider site="app" api="/api" requireInteraction={false}>
        <Router />
      </AnalytikProvider>,
    )
    history.pushState({}, '', '/two')
    expect((await wire.sent()).map((s) => s.body.u)).toEqual([
      'https://app.example.com/home',
      'https://app.example.com/two',
    ])
  })
})

describe('TrackClick', () => {
  it('tracks the goal and still runs the child onClick', async () => {
    const client = fakeClient()
    const own = vi.fn()
    const view = await render(
      <AnalytikProvider client={client}>
        <TrackClick event="cta" props={{ place: 'hero' }}>
          <button type="button" onClick={own}>
            Start
          </button>
        </TrackClick>
        <TrackClick event="plain">
          <a href="#x">Plain</a>
        </TrackClick>
      </AnalytikProvider>,
    )
    await click(view.container.querySelector('button'))
    await click(view.container.querySelector('a'))
    expect(client.track.mock.calls).toEqual([
      ['cta', { place: 'hero' }],
      ['plain', undefined],
    ])
    expect(own).toHaveBeenCalledOnce()
  })
})

describe('useTrackEvent', () => {
  it('returns one function that sends the goal with the call’s props added', async () => {
    const client = fakeClient()
    const seen: unknown[] = []
    function Button() {
      const send = useTrackEvent('signup', { plan: 'pro' })
      seen.push(send)
      return (
        <button type="button" onClick={() => send({ from: 'hero' })}>
          Go
        </button>
      )
    }
    const view = await render(
      <AnalytikProvider client={client}>
        <Button />
      </AnalytikProvider>,
    )
    await click(view.container.querySelector('button'))
    expect(client.track).toHaveBeenCalledWith('signup', { plan: 'pro', from: 'hero' })
    expect(new Set(seen).size).toBe(1)
  })
})

describe('useTrackVisible', () => {
  type Callback = (entries: { isIntersecting: boolean }[]) => void
  it('sends the goal once, when the element first shows', async () => {
    const callbacks: Callback[] = []
    const disconnect = vi.fn()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: Callback) {
          callbacks.push(callback)
        }
        observe() {}
        disconnect = disconnect
      },
    )
    try {
      const client = fakeClient()
      function Banner() {
        const ref = useTrackVisible('banner_seen', { props: { id: 'a' } })
        return <div ref={ref}>Hi</div>
      }
      await render(
        <AnalytikProvider client={client}>
          <Banner />
        </AnalytikProvider>,
      )
      callbacks[0]?.([{ isIntersecting: false }])
      expect(client.track).not.toHaveBeenCalled()
      callbacks[0]?.([{ isIntersecting: true }])
      callbacks[0]?.([{ isIntersecting: true }])
      expect(client.track).toHaveBeenCalledOnce()
      expect(client.track).toHaveBeenCalledWith('banner_seen', { id: 'a' })
      expect(disconnect).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('does nothing where IntersectionObserver is missing', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    try {
      const client = fakeClient()
      function Banner() {
        return <div ref={useTrackVisible('x')}>Hi</div>
      }
      await render(
        <AnalytikProvider client={client}>
          <Banner />
        </AnalytikProvider>,
      )
      expect(client.track).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('useConsent', () => {
  function Banner() {
    const { granted, grant, revoke } = useConsent()
    return (
      <div>
        <output>{String(granted)}</output>
        <button type="button" onClick={grant}>
          grant
        </button>
        <button type="button" onClick={revoke}>
          revoke
        </button>
      </div>
    )
  }

  it('reads an earlier answer, grants and revokes through the client', async () => {
    localStorage.setItem('analytik_consent', '0')
    try {
      const client = fakeClient()
      const view = await render(
        <AnalytikProvider client={client}>
          <Banner />
        </AnalytikProvider>,
      )
      const [grant, revoke] = Array.from(view.container.querySelectorAll('button'))
      const state = () => view.container.querySelector('output')?.textContent
      expect(state()).toBe('false')
      await click(grant ?? null)
      expect(client.consent).toHaveBeenCalledOnce()
      expect(state()).toBe('true')
      await click(revoke ?? null)
      expect(client.withdrawConsent).toHaveBeenCalledOnce()
      expect(state()).toBe('false')
    } finally {
      localStorage.removeItem('analytik_consent')
    }
  })
})

describe('hooks on the server', () => {
  it('render without error and send nothing', () => {
    function All() {
      const send = useTrackEvent('x')
      const ref = useTrackVisible('y')
      const { granted } = useConsent()
      return (
        <div ref={ref} data-send={typeof send} data-granted={String(granted)}>
          ok
        </div>
      )
    }
    expect(renderToString(<All />)).toContain('data-granted="null"')
  })
})
