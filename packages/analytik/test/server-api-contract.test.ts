import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { KEY_ROUTES } from '../src/server/key-access'
import { openApiDocument } from '../src/server/openapi'
import { RESPONSE_SCHEMAS } from '../src/server/openapi-schemas'
import { createTestAnalytik, seedEvents, type TestAnalytik } from '../src/testing'

type Json = Record<string, unknown>

/** The problems of `value` against a JSON Schema, as `path: what`. Covers the keywords the document uses. */
export function violations(schema: Json, value: unknown, path = '$'): string[] {
  if (Array.isArray(schema.oneOf)) {
    const attempts = (schema.oneOf as Json[]).map((option) => violations(option, value, path))
    return attempts.some((found) => found.length === 0) ? [] : (attempts[0] ?? [`${path}: matches none`])
  }
  if ('const' in schema) return Object.is(schema.const, value) ? [] : [`${path}: expected ${String(schema.const)}`]
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  const allowed = ([] as unknown[]).concat(schema.type ?? [])
  const fits = (type: unknown) =>
    type === kind || (type === 'integer' && Number.isInteger(value)) || (type === 'number' && kind === 'number')
  if (allowed.length > 0 && !allowed.some(fits)) return [`${path}: expected ${allowed.join(' or ')}, got ${kind}`]
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return [`${path}: ${String(value)} is not allowed`]
  const found: string[] = []
  if (kind === 'array' && schema.items) {
    ;(value as unknown[]).forEach((item, index) =>
      found.push(...violations(schema.items as Json, item, `${path}[${index}]`)),
    )
  }
  if (kind === 'object') {
    const object = value as Json
    const properties = (schema.properties ?? {}) as Record<string, Json>
    for (const key of (schema.required ?? []) as string[]) {
      if (!(key in object)) found.push(`${path}.${key}: missing`)
    }
    for (const [key, item] of Object.entries(object)) {
      if (properties[key]) found.push(...violations(properties[key], item, `${path}.${key}`))
      else if (schema.additionalProperties === false) found.push(`${path}.${key}: not declared`)
    }
  }
  return found
}

describe('the schema checker', () => {
  const schema: Json = {
    type: 'object',
    required: ['a'],
    additionalProperties: false,
    properties: { a: { type: ['number', 'null'] }, b: { type: 'array', items: { type: 'string' } } },
  }
  it('names a field the schema does not declare', () => {
    expect(violations(schema, { a: 1, extra: true })).toEqual(['$.extra: not declared'])
  })
  it('names a missing field, a wrong type and a wrong item', () => {
    expect(violations(schema, {})).toEqual(['$.a: missing'])
    expect(violations(schema, { a: 'x' })).toEqual(['$.a: expected number or null, got string'])
    expect(violations(schema, { a: null, b: ['x', 2] })).toEqual(['$.b[1]: expected string, got number'])
  })
})

describe('real responses match the OpenAPI document', () => {
  let test: TestAnalytik
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    test = await createTestAnalytik({ now: Date.UTC(2026, 3, 10, 12), privacyMode: 'persistent' })
    const seeded = await seedEvents(test, { visitors: 6, days: 3 })
    ids.range = `from=${seeded.from}&to=${seeded.to}&tz=UTC`
    await test.postEvent({ t: 'goal', n: 'purchase', p: { plan: 'pro' } })
    await test.postEvent({ t: 'ping', d: 5000 })
    await test.analytik.recordPayment({ siteId: test.siteId, id: 'pay-1', amount: 1900, currency: 'USD' })
    const funnel = await test.request(`/sites/${test.siteId}/funnels`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Signup',
        steps: [
          { type: 'page', match: '/' },
          { type: 'goal', match: 'signup' },
        ],
      }),
    })
    ids.fid = ((await funnel.json()) as { id: string }).id
    const sessions = (await (await test.request(`/sites/${test.siteId}/sessions?${ids.range}`)).json()) as {
      items: { id: string }[]
    }
    ids.sid = sessions.items[0]?.id ?? ''
    const key = await test.request('/api-keys', {
      method: 'POST',
      body: JSON.stringify({ label: 'Contract', password: 'analytik-testing-password' }),
    })
    ids.key = ((await key.json()) as { secret: string }).secret
  })
  afterAll(() => test.close())

  const reads = KEY_ROUTES.filter((route) => route.access !== 'closed' && route.method === 'GET')
  // Routes whose answer is not a JSON body of its own: an image, a stream, the document itself.
  const NOT_JSON = ['/openapi.json', '/sites/:id/favicon', '/sites/:id/export']

  it('has a schema for every read route that answers JSON', () => {
    const missing = reads
      .filter((route) => !NOT_JSON.includes(route.path) && !RESPONSE_SCHEMAS[`GET ${route.path}`])
      .map((route) => route.path)
    expect(missing).toEqual([])
    expect(Object.keys(RESPONSE_SCHEMAS).filter((key) => !reads.some((r) => key === `GET ${r.path}`))).toEqual([])
  })

  it('puts the schema in the document', () => {
    const doc = openApiDocument() as { paths: Record<string, { get?: { responses: Json } }> }
    const overview = doc.paths['/sites/{id}/overview']?.get?.responses['200'] as { content: Json }
    expect(JSON.stringify(overview.content)).toContain('revenuePerVisitor')
  })

  for (const route of reads.filter((r) => RESPONSE_SCHEMAS[`GET ${r.path}`])) {
    it(`GET ${route.path} answers as declared`, async () => {
      const path = route.path
        .replace(':id', test.siteId)
        .replace(':sid', ids.sid ?? '')
        .replace(':fid', ids.fid ?? '')
      const query = route.path.endsWith('/properties') ? `${ids.range}&name=signup` : ids.range
      const response = await test.analytik.app.request(`${test.apiUrl}/v1${path}?${query}&dimension=page&limit=50`, {
        headers: { authorization: `Bearer ${ids.key}` },
      })
      const body = (await response.json()) as unknown
      expect(response.status, JSON.stringify(body)).toBe(200)
      expect(violations(RESPONSE_SCHEMAS[`GET ${route.path}`] as Json, body)).toEqual([])
    })
  }
})
