import { describe, expect, it } from 'vitest'

import { AreaChart, MultiChart } from '../src/dashboard/charts'
import { bucketSize, MAX_POINTS, reduceSeries, reduceTimes } from '../src/dashboard/reduce-series'
import { render } from './react-render'

const HOUR = 3_600_000
const year = Array.from({ length: 8760 }, (_, i) => ({ ts: i * HOUR, value: (i * 7) % 13 }))
const props = { label: 'Visitors', formatValue: (v: number) => `${v} v`, formatTime: (ts: number) => `t${ts / HOUR}` }
const total = year.reduce((sum, p) => sum + p.value, 0)

describe('reduceSeries', () => {
  it('leaves a series that is short enough as it is', () => {
    expect(bucketSize(30)).toBe(1)
    expect(bucketSize(MAX_POINTS)).toBe(1)
    expect(reduceSeries([1, 2, 3], 1)).toEqual([1, 2, 3])
    expect(reduceTimes([5, 6, 7], 1)).toEqual([5, 6, 7])
  })

  it('merges runs of equal size into at most the limit, keeping the sum', () => {
    expect(bucketSize(8760)).toBe(22)
    const merged = reduceSeries(
      year.map((p) => p.value),
      22,
    )
    expect(merged.length).toBeLessThanOrEqual(MAX_POINTS)
    expect(merged.reduce((sum, value) => sum + value, 0)).toBe(total)
    expect(
      reduceTimes(
        year.map((p) => p.ts),
        22,
      ),
    ).toHaveLength(merged.length)
  })

  it('averages rates, and leaves a gap where a group has no value', () => {
    expect(reduceSeries([10, 20, 30, 40, 50], 2, 'mean')).toEqual([15, 35, 50])
    expect(reduceSeries([1, undefined, undefined, undefined, 5], 2, 'sum', true)).toEqual([1, undefined, 5])
    expect(reduceSeries([undefined, undefined], 2)).toEqual([0])
  })
})

describe('charts over a long range', () => {
  it('AreaChart draws a year of hours as at most 400 points, with the same total and the bucket size in its text', async () => {
    const { container } = await render(<AreaChart points={year} {...props} />)
    const rows = [...container.querySelectorAll('tbody tr')]
    expect(rows.length).toBeLessThanOrEqual(MAX_POINTS)
    const sum = rows.reduce((acc, row) => acc + Number(row.querySelector('td')?.textContent.replace(' v', '')), 0)
    expect(sum).toBe(total)
    const caption = container.querySelector('figcaption')?.textContent ?? ''
    expect(caption).toContain(`${rows.length} points`)
    expect(caption).toContain('Each point merges 22 buckets.')
    // The peak is still the largest single bucket.
    expect(caption).toContain('peak 12 v')
  })

  it('AreaChart draws a short series untouched', async () => {
    const { container } = await render(<AreaChart points={year.slice(0, 30)} {...props} />)
    expect(container.querySelectorAll('tbody tr')).toHaveLength(30)
    expect(container.querySelector('figcaption')?.textContent).not.toContain('merges')
  })

  it('MultiChart sums counts and averages rates', async () => {
    const times = year.map((p) => p.ts)
    const { container } = await render(
      <MultiChart
        times={times}
        formatTime={props.formatTime}
        series={[
          {
            key: 'v',
            label: 'Visitors',
            values: year.map((p) => p.value),
            kind: 'area',
            colour: 'red',
            scale: 'count',
            formatValue: String,
          },
          {
            key: 'r',
            label: 'Rate',
            values: year.map(() => 0.5),
            kind: 'line',
            colour: 'blue',
            scale: 'percent',
            merge: 'mean',
            formatValue: String,
          },
        ]}
      />,
    )
    const rows = [...container.querySelectorAll('tbody tr')]
    expect(rows.length).toBeLessThanOrEqual(MAX_POINTS)
    expect(rows.reduce((acc, row) => acc + Number(row.querySelectorAll('td')[0]?.textContent), 0)).toBe(total)
    expect(rows.every((row) => row.querySelectorAll('td')[1]?.textContent === '0.5')).toBe(true)
  })
})
