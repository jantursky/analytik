import { afterEach, describe, expect, it, vi } from 'vitest'

import { AnalytikProvider } from '../src/react/index'
import { render } from './react-render'

afterEach(() => vi.restoreAllMocks())

describe('AnalytikProvider options', () => {
  it('warns once, while developing, about an option JSON cannot carry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const options = { site: 'app', api: '/api', requireInteraction: false, beforeSend: () => null }
    await render(<AnalytikProvider {...(options as object as { site: string })} />)
    await render(<AnalytikProvider {...(options as object as { site: string })} />)
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0]?.[0])).toContain('"beforeSend"')
  })

  it('says nothing for plain options', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await render(<AnalytikProvider site="app" api="/api" requireInteraction={false} />)
    expect(warn).not.toHaveBeenCalled()
  })
})
