import { afterEach, describe, expect, it } from 'vitest'

import { channelSql, parseChannelRules } from '../src/server/channel-rules'
import type { BreakdownRow, Site } from '../src/shared/types'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

const RANGE = 'from=2026-03-16&to=2026-03-16&tz=UTC'

describe('channel rules', () => {
  it('normalises hosts and tags and refuses anything that is not one', () => {
    expect(
      parseChannelRules([
        { type: 'host', value: ' WWW.News.Example.com ', channel: 'Email' },
        { type: 'tag', value: 'my_newsletter', channel: 'Email' },
      ]),
    ).toEqual([
      { type: 'host', value: 'news.example.com', channel: 'Email' },
      { type: 'tag', value: 'my_newsletter', channel: 'Email' },
    ])
    for (const bad of [
      [{ type: 'host', value: "a'; DROP TABLE sessions; --", channel: 'Email' }],
      [{ type: 'host', value: 'a%b.com', channel: 'Email' }],
      [{ type: 'tag', value: '', channel: 'Email' }],
      [{ type: 'host', value: 'example.com', channel: 'Nowhere' }],
      [{ type: 'path', value: 'example.com', channel: 'Email' }],
      ['example.com'],
      Array.from({ length: 51 }, () => ({ type: 'tag', value: 'a', channel: 'Email' })),
      'not a list',
    ]) {
      expect(() => parseChannelRules(bad)).toThrow()
    }
  })

  it('writes no rule into the SQL that is not valid, and nothing at all for no rules', () => {
    expect(channelSql(undefined)).toBe('s.channel')
    expect(channelSql([])).toBe('s.channel')
    expect(channelSql([{ type: 'host', value: "x' OR '1'='1", channel: 'Email' }])).toBe('s.channel')
    expect(channelSql([{ type: 'tag', value: 'news', channel: 'Email' }])).toContain("THEN 'Email'")
  })
})

describe.each(storageKinds())('channel rules on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())

  const setup = async () => {
    server = await testServer(kind)
    const siteId = (await server.createSite({ privacyMode: 'persistent' })).site.id
    const visit = (id: string, referrer: string, query = '') =>
      server.event({
        w: siteId,
        t: 'pageview',
        u: `https://example.com/${query}`,
        r: referrer,
        m: 'persistent',
        vid: `visitor-${id}`,
        sid: `session-${id}`,
      })
    await visit('1', 'https://news.example.org/issue-12')
    await visit('2', 'https://sub.news.example.org/')
    await visit('3', 'https://www.google.com/search?q=x')
    await visit('4', '', '?utm_source=Weekly_Digest')
    const channels = async (filter = '') =>
      (await server.adminJson<BreakdownRow[]>(`/sites/${siteId}/breakdown?${RANGE}&dimension=channel${filter}`))
        .map((row) => `${row.key}:${row.visitors}`)
        .sort()
    const patch = (channelRules: unknown) =>
      server.adminJson<Site>(`/sites/${siteId}`, { method: 'PATCH', json: { channelRules } })
    return { siteId, channels, patch }
  }

  it('matches a host longer than the pattern D1 takes, and its subdomains', async () => {
    const { siteId, channels, patch } = await setup()
    const host = `${'h'.repeat(56)}.com`
    await server.event({
      w: siteId,
      t: 'pageview',
      u: 'https://example.com/',
      r: `https://mail.${host}/`,
      m: 'persistent',
      vid: 'visitor-long',
      sid: 'session-long',
    })
    await patch([{ type: 'host', value: host, channel: 'Email' }])
    expect(await channels()).toContain('Email:1')
  })

  it('counts past visits under the rule, in breakdowns, filters and totals, and restores them when it goes', async () => {
    const { siteId, channels, patch } = await setup()
    expect(await channels()).toEqual(['Organic Search:1', 'Referral:3'])

    await patch([
      { type: 'host', value: 'news.example.org', channel: 'Email' },
      { type: 'tag', value: 'weekly_digest', channel: 'Email' },
    ])
    expect(await channels()).toEqual(['Email:3', 'Organic Search:1'])
    const filtered = await server.adminJson<{ visitors: { value: number } }>(
      `/sites/${siteId}/overview?${RANGE}&channel=Email`,
    )
    expect(filtered.visitors.value).toBe(3)
    const total = await server.admin(`/sites/${siteId}/breakdown?${RANGE}&dimension=channel&limit=1&offset=1`)
    expect(total.headers.get('x-total-count')).toBe('2')

    await patch([])
    expect(await channels()).toEqual(['Organic Search:1', 'Referral:3'])
    // Nothing was written to the stored sessions along the way.
    expect(await server.rows('SELECT DISTINCT channel FROM sessions ORDER BY channel')).toEqual([
      { channel: 'Organic Search' },
      { channel: 'Referral' },
    ])
  })

  it('lets the first matching rule decide and a site rule beat a built-in channel', async () => {
    const { channels, patch } = await setup()
    await patch([
      { type: 'host', value: 'google.com', channel: 'Paid' },
      { type: 'host', value: 'news.example.org', channel: 'Email' },
      { type: 'host', value: 'sub.news.example.org', channel: 'Organic Social' },
    ])
    expect(await channels()).toEqual(['Email:2', 'Paid:1', 'Referral:1'])
  })

  it('keeps the old rules when a new list is refused', async () => {
    const { siteId, patch } = await setup()
    await patch([{ type: 'tag', value: 'news', channel: 'Email' }])
    const response = await server.admin(`/sites/${siteId}`, {
      method: 'PATCH',
      json: { channelRules: [{ type: 'tag', value: 'news', channel: 'Nowhere' }] },
    })
    expect(response.status).toBe(400)
    expect((await server.adminJson<Site>(`/sites/${siteId}`)).channelRules).toEqual([
      { type: 'tag', value: 'news', channel: 'Email' },
    ])
  })
})
