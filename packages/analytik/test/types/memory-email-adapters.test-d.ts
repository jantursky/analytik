import { describe, expectTypeOf, it } from 'vitest'

import { toPayment, verify } from '../../src/adapters/stripe'
import { cloudflareSender, httpSender, resendSender } from '../../src/server/email/senders'
import type { Storage } from '../../src/server'
import { d1Storage } from '../../src/storage/d1'
import { memoryStorage } from '../../src/storage/memory'
import { postgresStorage } from '../../src/storage/postgres'
import { sqliteStorage } from '../../src/storage/sqlite'

describe('storages and senders', () => {
  it('every storage factory returns a Storage', () => {
    expectTypeOf(memoryStorage).returns.toEqualTypeOf<Storage>()
    expectTypeOf(sqliteStorage).parameter(0).toBeString()
    expectTypeOf(sqliteStorage).returns.toEqualTypeOf<Storage>()
    expectTypeOf(d1Storage).returns.toEqualTypeOf<Storage>()
    expectTypeOf(postgresStorage).returns.toEqualTypeOf<Storage>()
  })

  it('every email sender is a function of a message', () => {
    expectTypeOf(resendSender).parameter(0).toHaveProperty('apiKey')
    expectTypeOf(httpSender).parameter(0).toHaveProperty('url')
    expectTypeOf(cloudflareSender).toBeFunction()
    expectTypeOf(resendSender({ apiKey: 'x' })).toBeFunction()
  })

  it('an adapter verifies a request and turns an event into a payment', () => {
    expectTypeOf(verify).returns.toEqualTypeOf<Promise<boolean>>()
    expectTypeOf(toPayment).parameter(0).toBeUnknown()
  })
})
