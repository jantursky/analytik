import { describe, expect, it } from 'vitest'

// A plain script of the repository; the address is a variable so no declarations are looked for.
const script = new URL('../../../scripts/flaky-annotations.js', import.meta.url).href
const { annotations } = (await import(script)) as { annotations: (report: unknown) => string[] }

const report = {
  suites: [
    {
      title: 'funnels.spec.ts',
      file: 'funnels.spec.ts',
      specs: [
        { title: 'steady', file: 'funnels.spec.ts', line: 4, tests: [{ status: 'expected' }] },
        { title: 'shaky', file: 'funnels.spec.ts', line: 9, tests: [{ status: 'flaky' }] },
      ],
      suites: [
        {
          title: 'nested',
          specs: [{ title: 'also shaky', file: 'funnels.spec.ts', line: 20, tests: [{ status: 'flaky' }] }],
        },
      ],
    },
  ],
}

describe('scripts/flaky-annotations.js', () => {
  it('writes one GitHub warning for each test that passed only on a retry', () => {
    expect(annotations(report)).toEqual([
      '::warning file=apps/example/e2e/funnels.spec.ts,line=9,title=Flaky e2e test::shaky passed only on a retry',
      '::warning file=apps/example/e2e/funnels.spec.ts,line=20,title=Flaky e2e test::nested › also shaky passed only on a retry',
    ])
  })

  it('writes none when nothing was retried', () => {
    expect(annotations({ suites: [] })).toEqual([])
  })
})
