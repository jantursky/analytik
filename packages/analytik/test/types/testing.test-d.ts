import { describe, expectTypeOf, it } from 'vitest'

import { createTestAnalytik, type TestAnalytik, type TestAnalytikOptions, type TestEvent } from '../../src/testing'

describe('analytik/testing', () => {
  it('creates a test instance asynchronously', () => {
    expectTypeOf(createTestAnalytik).parameter(0).toEqualTypeOf<TestAnalytikOptions | undefined>()
    expectTypeOf(createTestAnalytik).returns.toEqualTypeOf<Promise<TestAnalytik>>()
  })

  it('has the helpers', () => {
    expectTypeOf<TestAnalytik['siteId']>().toBeString()
    expectTypeOf<TestAnalytik['apiKey']>().toBeString()
    expectTypeOf<TestAnalytik['now']>().toBeNumber()
    expectTypeOf<TestAnalytik['postEvent']>().parameter(0).toEqualTypeOf<TestEvent | undefined>()
    expectTypeOf<TestAnalytik['postEvent']>().returns.toEqualTypeOf<Promise<Response>>()
    expectTypeOf<TestAnalytik['reset']>().toEqualTypeOf<() => Promise<void>>()
    expectTypeOf<TestAnalytik['advance']>().toEqualTypeOf<(ms: number) => void>()
  })
})
