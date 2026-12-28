import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

import type { Comparison, Filters, Interval } from '../shared/types'
import { FilterEditor } from './filter-editor'
import { describeFilter } from './filters'
import { Icon } from './icons'
import { msg, t } from './i18n'
import { type DateRange, intervalsFor, shiftRange } from './range'
import { SegmentMenu, useSegments } from './segments'
import { DateRangePicker } from './ui/date-picker'
import { Select } from './ui/select'

/** Previous and next period arrows around a date range popover with presets and a calendar. */
export function RangePicker({
  range,
  onChange,
  timeZone,
}: {
  range: DateRange
  onChange: (range: DateRange) => void
  timeZone?: string
}) {
  // Only decides whether "Next" starts enabled; stepping itself reads the clock.
  const [openedAt] = useState(() => Date.now())
  const step = (direction: -1 | 1): void => {
    const next = shiftRange(range, direction, Date.now(), timeZone)
    if (next) onChange(next)
  }
  return (
    <div className="analytik-range">
      <button type="button" className="analytik-pill-icon" aria-label={t('Previous period')} onClick={() => step(-1)}>
        <Icon name="prev" />
      </button>
      <DateRangePicker range={range} onChange={onChange} timeZone={timeZone} />
      <button
        type="button"
        className="analytik-pill-icon"
        aria-label={t('Next period')}
        disabled={!shiftRange(range, 1, openedAt, timeZone)}
        onClick={() => step(1)}
      >
        <Icon name="next" />
      </button>
    </div>
  )
}

const INTERVAL_LABELS: Record<Interval, string> = {
  hour: msg('By hour'),
  day: msg('By day'),
  week: msg('By week'),
  month: msg('By month'),
}

/** Bucket size of the chart, limited to the ones that suit the range. */
export function IntervalPicker({ range, onChange }: { range: DateRange; onChange: (range: DateRange) => void }) {
  return (
    <Select
      label={t('Interval')}
      hideLabel
      className="analytik-pill"
      value={range.interval}
      options={intervalsFor(range.from, range.to).map((value) => ({ value, label: t(INTERVAL_LABELS[value]) }))}
      onChange={(interval) => onChange({ ...range, interval })}
    />
  )
}

const COMPARE_OPTIONS: { value: Comparison | ''; label: string }[] = [
  { value: '', label: msg('No comparison') },
  { value: 'previous', label: msg('Previous period') },
  { value: 'year', label: msg('Same period last year') },
]

/** Whether to load the period before, or the same dates a year earlier, beside the range. Off by default: it costs a second read. */
export function ComparePicker({
  compare,
  onChange,
}: {
  compare: Comparison | undefined
  onChange: (compare: Comparison | undefined) => void
}) {
  return (
    <Select
      label={t('Compare')}
      hideLabel
      className="analytik-pill analytik-compare"
      value={compare ?? ''}
      options={COMPARE_OPTIONS.map(({ value, label }) => ({ value, label: t(label) }))}
      onChange={(value) => onChange(value || undefined)}
    />
  )
}

/** One active filter: its sentence opens the editor, the cross removes it. */
export function FilterChip({
  dimension,
  value,
  filters,
  onChange,
  onRemove,
}: {
  dimension: string
  value: string
  filters: Filters
  onChange: (filters: Filters) => void
  onRemove: (from: HTMLElement) => void
}) {
  const [editing, setEditing] = useState(false)
  const sentence = describeFilter(dimension, value)
  return (
    <motion.span
      layout
      className="analytik-chip"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
    >
      <FilterEditor
        open={editing}
        onOpenChange={setEditing}
        filters={filters}
        edited={dimension}
        onApply={onChange}
        trigger={
          <button type="button" className="analytik-chip-edit">
            {sentence}
          </button>
        }
      />
      <button
        type="button"
        className="analytik-chip-remove"
        aria-label={t('Remove filter {filter}', { filter: sentence })}
        onClick={(event) => onRemove(event.currentTarget)}
      >
        <Icon name="close" />
      </button>
    </motion.span>
  )
}

/** Moves focus off a filter that is about to go: to the next one, else the one before, else "Add filter". */
function keepFocus(from: HTMLElement): void {
  const root = from.closest('.analytik')
  const chips = [...(root?.querySelectorAll<HTMLElement>('.analytik-chip-edit') ?? [])]
  const at = chips.findIndex((chip) => chip.parentElement === from.closest('.analytik-chip'))
  const next = chips[at + 1] ?? chips[at - 1] ?? root?.querySelector<HTMLElement>('.analytik-add-filter')
  next?.focus()
}

export function FilterBar({ filters, onChange }: { filters: Filters; onChange: (filters: Filters) => void }) {
  const entries = Object.entries(filters).filter((entry): entry is [string, string] => entry[1] != null)
  const { segments } = useSegments()
  return (
    <AnimatePresence initial={false}>
      {(entries.length > 0 || segments.length > 0) && (
        <motion.div
          className="analytik-filters"
          role="group"
          aria-label={t('Active filters')}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
        >
          <AnimatePresence initial={false} mode="popLayout">
            {entries.map(([dimension, value]) => (
              <FilterChip
                key={dimension}
                dimension={dimension}
                value={value}
                filters={filters}
                onChange={onChange}
                onRemove={(from) => {
                  keepFocus(from)
                  onChange(Object.fromEntries(entries.filter(([d]) => d !== dimension)))
                }}
              />
            ))}
          </AnimatePresence>
          {entries.length > 1 && (
            <button
              type="button"
              className="analytik-link"
              onClick={(event) => {
                event.currentTarget.closest('.analytik')?.querySelector<HTMLElement>('.analytik-add-filter')?.focus()
                onChange({})
              }}
            >
              {t('Clear all')}
            </button>
          )}
          <SegmentMenu filters={filters} onApply={onChange} />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
