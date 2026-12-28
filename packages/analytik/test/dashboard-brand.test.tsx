import { afterEach, describe, expect, it } from 'vitest'

import { Dashboard } from '../src/dashboard/index'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { render } from './react-render'

const brand = { name: 'Acme Stats', logo: <img src="/logo.svg" alt="" /> }

afterEach(() => localStorage.clear())

const show = async (api = fakeApi(), props: { brand?: typeof brand } = { brand }) =>
  render(<Dashboard api="/api" fetcher={api.fetcher} {...props} />)

describe('branding', () => {
  it('puts the name and logo in the header in place of the mark', async () => {
    const { container } = await show()
    const header = await waitFor(() => container.querySelector('.analytik-header .analytik-brand'), {
      timeout: 10_000,
    })
    expect(header.textContent).toBe('Acme Stats')
    expect(header.querySelector('img')?.getAttribute('src')).toBe('/logo.svg')
    expect(header.querySelector('.analytik-brand-mark')).toBeNull()
  })

  it('brands the sign-in page', async () => {
    const api = fakeApi({ 'GET /sites': () => Response.json({ error: 'Unauthorized' }, { status: 401 }) })
    const { container } = await show(api)
    const login = await waitFor(() => container.querySelector('.analytik-login h1'), { timeout: 10_000 })
    expect(login.textContent).toBe('Sign in to Acme Stats')
    expect(container.querySelector('.analytik-login-brand')?.textContent).toBe('Acme Stats')
    expect(container.querySelector('.analytik-brand-mark')).toBeNull()
  })

  it('shows the brand while loading, and nothing of it without one', async () => {
    const never = fakeApi({ 'GET /sites': () => new Promise<never>(() => undefined) })
    const branded = await show(never)
    expect(branded.container.querySelector('.analytik-brand-loading')?.textContent).toBe('Acme Stats')
    const plain = await show(never, {})
    expect(plain.container.querySelector('.analytik-brand-loading')).toBeNull()
  })

  it('keeps the analytik mark without a brand', async () => {
    const { container } = await show(fakeApi(), {})
    const header = await waitFor(() => container.querySelector('.analytik-header .analytik-brand'), {
      timeout: 10_000,
    })
    expect(header.querySelector('.analytik-brand-mark')).not.toBeNull()
  })
})
