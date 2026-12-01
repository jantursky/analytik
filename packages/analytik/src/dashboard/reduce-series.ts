/** How neighbouring buckets are combined: counts and money add up, rates average. */
export type MergeMode = 'sum' | 'mean'

/** The most points a chart draws; a longer series is merged down to this. */
export const MAX_POINTS = 400

/** How many neighbouring buckets one drawn point merges: 1 for a series that is short enough. */
export const bucketSize = (count: number, max = MAX_POINTS): number => (count <= max ? 1 : Math.ceil(count / max))

/**
 * Merges every `size` neighbouring values into one: their sum, so totals stay, or their mean for rates and durations,
 * which add up to nonsense. A missing value (`undefined`) counts as nothing; a group with none stays missing.
 */
export function reduceSeries(values: readonly (number | undefined)[], size: number, merge?: MergeMode): number[]
export function reduceSeries(
  values: readonly (number | undefined)[],
  size: number,
  merge: MergeMode,
  keepGaps: true,
): (number | undefined)[]
export function reduceSeries(
  values: readonly (number | undefined)[],
  size: number,
  merge: MergeMode = 'sum',
  keepGaps = false,
): (number | undefined)[] {
  if (size <= 1) return keepGaps ? [...values] : values.map((value) => value ?? 0)
  const out: (number | undefined)[] = []
  for (let start = 0; start < values.length; start += size) {
    const group = values.slice(start, start + size).filter((value): value is number => value !== undefined)
    if (group.length === 0) out.push(keepGaps ? undefined : 0)
    else {
      const sum = group.reduce((total, value) => total + value, 0)
      out.push(merge === 'mean' ? sum / group.length : sum)
    }
  }
  return out
}

/** The time of each merged point: the start of its first bucket. */
export const reduceTimes = (times: readonly number[], size: number): number[] =>
  size <= 1 ? [...times] : times.filter((_, index) => index % size === 0)
