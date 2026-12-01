import { afterEach, describe, expect, it } from 'vitest'

import { DAY } from '../src/shared/time'
import { storageKinds } from './helpers/databases'
import { type TestServer, testServer } from './helpers/server'

describe.each(storageKinds())('visitor window on %s', (kind) => {
  let server: TestServer
  afterEach(() => server.close())

  const visit = async (options: Parameters<typeof testServer>[1], days: number[]) => {
    server = await testServer(kind, options)
    const { site } = await server.createSite()
    for (const day of days) {
      server.advance(day * DAY)
      await server.event({ w: site.id, t: 'pageview', u: 'https://example.com/' })
    }
    return (await server.rows<{ visitor_id: string }>('SELECT visitor_id FROM events ORDER BY ts')).map(
      (row) => row.visitor_id,
    )
  }

  it('keeps one id for the month by default', async () => {
    const ids = await visit({}, [0, 1, 1])
    expect(new Set(ids).size).toBe(1)
  })

  it('gives a new id each day with the day window, and keeps it within a day', async () => {
    const ids = await visit({ privacy: { visitorWindow: 'day' } }, [0, 0, 1, 1])
    expect(ids).toHaveLength(4)
    expect(ids[0]).toBe(ids[1])
    expect(new Set(ids).size).toBe(3)
  })

  it('deletes the salts of earlier days', async () => {
    await visit({ privacy: { visitorWindow: 'day' } }, [0, 1, 1])
    const keys = (await server.rows<{ month: string }>('SELECT month FROM salts ORDER BY month')).map((r) => r.month)
    expect(keys.filter((key) => key.startsWith('d:'))).toEqual(['d:2026-03-18'])
  })
})
