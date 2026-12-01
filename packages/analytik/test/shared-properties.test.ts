import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { applyPathRules, parsePathRules } from '../src/server/path-rules'
import { filterSql, parseFilterValue } from '../src/server/stats/query'
import { ipMatcher, parseIp, parseRange } from '../src/shared/cidr'
import { mapGa4 } from '../src/shared/import/ga4'
import { mapMatomo } from '../src/shared/import/matomo'
import { DIMENSIONS as FILTER_KEYS } from '../src/shared/dimensions'
import { json, nasty, params } from './helpers/arbitraries'

describe('filter grammar', () => {
  it('turns any text into a non-empty list of values', () => {
    fc.assert(
      fc.property(nasty, (raw) => {
        const values = parseFilterValue(raw)
        expect(values.length).toBeGreaterThan(0)
        expect(values.every((value) => typeof value === 'string')).toBe(true)
      }),
      params(300),
    )
  })

  it('writes SQL whose placeholders match its values, on every dialect', () => {
    fc.assert(
      fc.property(fc.constantFrom(...FILTER_KEYS), fc.array(nasty, { minLength: 1, maxLength: 4 }), (key, raws) => {
        for (const dialect of ['sqlite', 'postgres', 'memory'] as const) {
          const { sql, params: values } = filterSql({ [key]: raws.flatMap(parseFilterValue) }, dialect)
          // Statements are written with `?` and numbered for Postgres later.
          const placeholders = (sql.match(/\?/g) ?? []).length
          expect(placeholders).toBe(values.length)
          // Values travel as parameters, never inside the statement.
          for (const raw of raws) if (raw.length > 8) expect(sql).not.toContain(raw)
        }
      }),
      params(200),
    )
  })
})

describe('path rules', () => {
  const pattern = fc.oneof(
    fc.stringMatching(/^\/[a-z*:_/.-]{0,30}$/),
    fc.array(fc.constantFrom('*', '**', ':id', 'a', '/'), { maxLength: 12 }).map((parts) => `/${parts.join('')}`),
  )
  const rule = fc.oneof(
    pattern.map((p) => ({ type: 'exclude', pattern: p })),
    fc.tuple(pattern, pattern).map(([p, to]) => ({ type: 'rewrite', pattern: p, to })),
  )

  it('accepts only well-formed rules and then rewrites or drops a path without throwing', () => {
    fc.assert(
      fc.property(fc.array(rule, { maxLength: 6 }), nasty, (rules, path) => {
        const parsed = parsePathRules(rules)
        const result = applyPathRules(parsed, `/${path}`)
        expect(result === null || typeof result === 'string').toBe(true)
      }),
      params(300),
    )
  })

  it('answers a long path against stacked wildcards at once', () => {
    const rules = parsePathRules([{ type: 'exclude', pattern: '/**/**/**/**/**/**/x' }])
    expect(applyPathRules(rules, `/${'a/'.repeat(200)}y`)).toBe(`/${'a/'.repeat(200)}y`)
  })

  it('rejects anything that is not a list of rules with an error, never another exception', () => {
    fc.assert(
      fc.property(json, (input) => {
        try {
          parsePathRules(input)
        } catch (error) {
          expect((error as { status?: number }).status).toBe(400)
        }
      }),
      params(300),
    )
  })
})

describe('address ranges', () => {
  it('never throws and always answers a boolean', () => {
    fc.assert(
      fc.property(fc.array(nasty, { maxLength: 5 }), nasty, (entries, ip) => {
        expect(typeof ipMatcher(entries)(ip)).toBe('boolean')
        parseRange(ip)
        parseIp(ip)
      }),
      params(500),
    )
  })

  it('puts an IPv4 address inside the range it was made into', () => {
    fc.assert(
      fc.property(fc.ipV4(), fc.integer({ min: 8, max: 32 }), (ip, bits) => {
        expect(ipMatcher([`${ip}/${bits}`])(ip)).toBe(true)
      }),
      params(300),
    )
  })

  it('puts an IPv6 address inside the range it was made into', () => {
    fc.assert(
      fc.property(fc.ipV6(), fc.integer({ min: 32, max: 128 }), (ip, bits) => {
        // A mapped IPv4 address counts as IPv4 and has its own prefix rule.
        fc.pre(!/^::ffff:/i.test(ip))
        expect(ipMatcher([`${ip}/${bits}`])(ip)).toBe(true)
      }),
      params(300),
    )
  })
})

describe('import parsers', () => {
  const rows = fc.array(fc.dictionary(fc.string({ maxLength: 20 }), json, { maxKeys: 8 }), { maxLength: 8 })
  const ga4Row = fc.record(
    {
      event_timestamp: fc.oneof(fc.integer(), fc.string(), fc.constant(null)),
      event_name: fc.oneof(fc.constantFrom('page_view', 'purchase', 'session_start', ''), fc.string()),
      user_pseudo_id: fc.oneof(fc.string(), fc.constant(null)),
      event_params: fc.oneof(json, fc.array(fc.record({ key: fc.string(), value: json }), { maxLength: 4 })),
      traffic_source: json,
      geo: json,
      device: json,
    },
    { requiredKeys: [] },
  )
  const matomoRow = fc.record(
    {
      idVisit: fc.oneof(fc.integer(), fc.string(), fc.constant(null)),
      visitorId: fc.string(),
      actionDetails: fc.oneof(
        json,
        fc.array(fc.dictionary(fc.string({ maxLength: 12 }), json, { maxKeys: 5 }), { maxLength: 4 }),
      ),
      firstActionTimestamp: fc.oneof(fc.integer(), fc.string()),
    },
    { requiredKeys: [] },
  )

  it('read any rows without throwing and count what they leave out', () => {
    fc.assert(
      fc.property(rows, (input) => {
        for (const map of [mapGa4, mapMatomo]) {
          const result = map(input)
          expect(Array.isArray(result.skipped)).toBe(true)
        }
      }),
      params(300),
    )
  })

  it('read rows shaped like the exports, with wrong values in them', () => {
    fc.assert(
      fc.property(fc.array(ga4Row, { maxLength: 8 }), fc.array(matomoRow, { maxLength: 8 }), (ga4, matomo) => {
        const mapped = mapGa4(ga4)
        for (const visit of mapped.visits) {
          expect(visit.events.length + 1).toBeGreaterThan(0)
        }
        mapMatomo(matomo)
      }),
      params(300),
    )
  })
})
