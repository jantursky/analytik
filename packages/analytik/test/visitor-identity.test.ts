import { describe, expect, it } from 'vitest'

import { createContext } from '../src/server/context'
import { strictVisitorId, visitorAddress } from '../src/server/privacy'
import type { CreateAnalytikOptions } from '../src/server/types'
import { PASSWORD, SECRET, START } from './helpers/server'
import { createStorage } from './helpers/databases'

describe('visitorAddress', () => {
  it('reduces an IPv6 address to its /64 prefix in canonical form', () => {
    expect(visitorAddress('2001:db8:abcd:12:1a2b:3c4d:5e6f:7788')).toBe('2001:0db8:abcd:0012/64')
    expect(visitorAddress('2001:DB8:ABCD:12::1')).toBe('2001:0db8:abcd:0012/64')
  })

  it('gives the same prefix for addresses that differ only inside the /64', () => {
    expect(visitorAddress('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(visitorAddress('2001:db8:1:2:1:2:3:4'))
  })

  it('gives different prefixes for different /64 networks', () => {
    expect(visitorAddress('2001:db8:1:2::1')).not.toBe(visitorAddress('2001:db8:1:3::1'))
  })

  it('keeps IPv4 addresses unchanged, including the mapped form', () => {
    expect(visitorAddress('203.0.113.7')).toBe('203.0.113.7')
    expect(visitorAddress('::ffff:203.0.113.7')).toBe('::ffff:203.0.113.7')
  })

  it('returns unparseable input unchanged', () => {
    expect(visitorAddress('')).toBe('')
    expect(visitorAddress('not-an-ip')).toBe('not-an-ip')
  })
})

describe('strictVisitorId', () => {
  const build = async () => {
    const storage = await createStorage('memory')
    await storage.migrate()
    const options = {
      storage,
      admin: { password: PASSWORD, secret: SECRET },
      now: () => START,
    } as CreateAnalytikOptions
    return createContext(options)
  }
  const UA = 'Mozilla/5.0 test'

  it('gives one visitor id to rotating IPv6 addresses in one /64', async () => {
    const ctx = await build()
    const a = await strictVisitorId(ctx, 'site_1', '2001:db8:1:2:aaaa:bbbb:cccc:dddd', UA, START)
    const b = await strictVisitorId(ctx, 'site_1', '2001:db8:1:2:1111:2222:3333:4444', UA, START)
    expect(a).toBe(b)
  })

  it('gives different visitor ids to different /64 networks', async () => {
    const ctx = await build()
    const a = await strictVisitorId(ctx, 'site_1', '2001:db8:1:2::1', UA, START)
    const b = await strictVisitorId(ctx, 'site_1', '2001:db8:1:3::1', UA, START)
    expect(a).not.toBe(b)
  })

  it('hashes IPv4 from the full address, as before', async () => {
    const ctx = await build()
    const a = await strictVisitorId(ctx, 'site_1', '203.0.113.7', UA, START)
    const b = await strictVisitorId(ctx, 'site_1', '203.0.113.8', UA, START)
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[0-9a-f]{32}$/)
  })
})
