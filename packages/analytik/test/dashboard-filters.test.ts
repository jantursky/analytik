import { describe, expect, it } from 'vitest'

import { describeFilter, editable, formatFilter, parseFilter } from '../src/dashboard/filters'

describe('filter values', () => {
  it.each([
    ['channel', '!Direct'],
    ['page', '*blog*'],
    ['page', '!*blog*|*docs*'],
    ['page', '/docs/*'],
    ['page', '/a|*b*|/c*'],
    ['country', 'DE|AT'],
    ['country', ''],
    ['country', '!'],
    ['source', 'Something new'],
    ['prop:plan', 'pro*|*x*'],
  ])('writes %s=%s back as it was after editing', (dimension, raw) => {
    const { operator, values } = editable(dimension, raw)
    expect(formatFilter(operator, values)).toBe(raw)
  })

  it('reads negation, "contains", a prefix and several values', () => {
    expect(parseFilter('page', '!*blog*|/x|/docs/*')).toEqual({
      negated: true,
      values: [
        { match: 'contains', text: 'blog' },
        { match: 'is', text: '/x' },
        { match: 'starts', text: '/docs/' },
      ],
    })
    // A property is matched exactly, stars and all.
    expect(parseFilter('prop:plan', '*x*').values).toEqual([{ match: 'is', text: '*x*' }])
  })

  it('reads as a sentence', () => {
    expect(describeFilter('channel', '!Direct')).toBe('Channel is not Direct')
    expect(describeFilter('country', 'DE|AT')).toBe('Country is Germany or Austria')
    expect(describeFilter('page', '*blog*')).toBe('Page contains blog')
    expect(describeFilter('page', '!/a|*b*')).toBe('Page is not /a and Page does not contain b')
    expect(describeFilter('city', '')).toBe('City is (none)')
    expect(describeFilter('prop:plan', 'pro')).toBe('plan is pro')
    expect(describeFilter('unknown', 'x')).toBe('unknown is x')
  })
})
