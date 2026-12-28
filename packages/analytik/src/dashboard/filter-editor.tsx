import { type ReactElement, type SubmitEvent, useId, useState } from 'react'

import { DIMENSIONS } from '../shared/dimensions'
import type { BreakdownRow, Dimension, Filters } from '../shared/types'
import { requestKey, useDashboard } from './context'
import { useResource } from './data'
import { dimensionLabel, editable, formatFilter, isProp, type Operator, OPERATOR_LABELS } from './filters'
import { Icon } from './icons'
import { t } from './i18n'
import { Popover } from './ui/popover'
import { Select } from './ui/select'
import { valueLabel } from './values'

const SUGGESTIONS = 8
const ALL_OPERATORS: Operator[] = ['is', 'not', 'contains', 'notContains']
const EXACT_OPERATORS: Operator[] = ['is', 'not']

/** The filters with one added or replaced; `replaced` is the dimension that was being edited. */
function withFilter(filters: Filters, replaced: string | undefined, dimension: string, value: string): Filters {
  const entries = Object.entries(filters).map(([key, current]): [string, string | undefined] =>
    key === replaced && key !== dimension ? [dimension, value] : [key, key === dimension ? value : current],
  )
  const next = Object.fromEntries(entries.filter(([key]) => key !== replaced || key === dimension))
  return { ...next, [dimension]: value }
}

function FilterForm({
  filters,
  edited,
  onApply,
}: {
  filters: Filters
  edited?: string
  onApply: (filters: Filters) => void
}) {
  const { client, site, query } = useDashboard()
  const start = (dimension: string): { operator: Operator; values: string[] } => {
    const raw = filters[dimension]
    return raw == null ? { operator: 'is', values: [] } : editable(dimension, raw)
  }
  const [dimension, setDimension] = useState<string>(edited ?? 'page')
  const [draft, setDraft] = useState(() => start(dimension))
  const [typed, setTyped] = useState('')
  const valueId = useId()
  const exact = isProp(dimension)
  const { operator, values } = draft

  // Suggested from what the other filters leave, so the filter being edited does not narrow its own choices.
  const others = { ...query, filters: { ...query.filters, [dimension]: undefined } }
  const rows = useResource<BreakdownRow[]>(requestKey('filter-values', site.id, dimension, others), () =>
    exact ? Promise.resolve([]) : client.breakdown(site.id, dimension as Dimension, others),
  )
  const matches = (value: string): boolean =>
    `${value} ${valueLabel(dimension, value)}`.toLowerCase().includes(typed.trim().toLowerCase())
  const suggested = (rows.data ?? []).map((row) => row.key).filter((key) => !values.includes(key) && matches(key))
  const choices = [...values, ...suggested.slice(0, SUGGESTIONS)]
  const chosen = typed.trim() && !values.includes(typed.trim()) ? [...values, typed.trim()] : values

  const toggle = (value: string): void =>
    setDraft({ operator, values: values.includes(value) ? values.filter((v) => v !== value) : [...values, value] })
  const add = (): void => {
    setDraft({ operator, values: chosen })
    setTyped('')
  }
  const pick = (next: string): void => {
    setDimension(next)
    setDraft(start(next))
    setTyped('')
  }
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault()
    // The popover may sit inside another form, which React would submit along with this one.
    event.stopPropagation()
    if (chosen.length > 0) onApply(withFilter(filters, edited, dimension, formatFilter(operator, chosen)))
  }
  // Properties are only offered when one is being edited; they are added from the properties of a goal.
  const dimensions: string[] = [...DIMENSIONS, ...Object.keys(filters).filter(isProp)]

  return (
    <form className="analytik-filter-form" onSubmit={submit}>
      <Select
        label={t('Dimension')}
        value={dimension}
        options={dimensions.map((value) => ({ value, label: dimensionLabel(value) }))}
        onChange={pick}
      />
      <Select
        label={t('Condition')}
        value={operator}
        options={(exact ? EXACT_OPERATORS : ALL_OPERATORS).map((value) => ({
          value,
          label: t(OPERATOR_LABELS[value]),
        }))}
        onChange={(next) => setDraft({ operator: next, values })}
      />
      <div className="analytik-field">
        <label className="analytik-field-label" htmlFor={valueId}>
          {t('Value')}
        </label>
        <input
          id={valueId}
          className="analytik-input"
          value={typed}
          autoComplete="off"
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            // Enter adds what is typed to the values; a second Enter, on the empty field, applies the filter.
            if (event.key !== 'Enter' || !typed.trim()) return
            event.preventDefault()
            add()
          }}
        />
      </div>
      {choices.length > 0 && (
        <fieldset className="analytik-filter-values">
          <legend className="analytik-sr-only">{t('Values')}</legend>
          {choices.map((value) => (
            <label key={value} className="analytik-check">
              <input type="checkbox" checked={values.includes(value)} onChange={() => toggle(value)} />
              <span>{value ? valueLabel(dimension, value) : t('(none)')}</span>
            </label>
          ))}
        </fieldset>
      )}
      <button type="submit" className="analytik-button" data-variant="primary" disabled={chosen.length === 0}>
        {t('Apply')}
      </button>
    </form>
  )
}

/** A popover that builds a filter, or changes the one of `edited`, and writes it in the syntax the API reads. */
export function FilterEditor({
  trigger,
  filters,
  edited,
  onApply,
  open,
  onOpenChange,
}: {
  trigger: ReactElement
  filters: Filters
  edited?: string
  onApply: (filters: Filters) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      label={edited ? t('Edit filter') : t('Add filter')}
      className="analytik-filter-popup"
      trigger={trigger}
    >
      <FilterForm
        filters={filters}
        edited={edited}
        onApply={(next) => {
          onOpenChange(false)
          onApply(next)
        }}
      />
    </Popover>
  )
}

/** The toolbar's button that adds a filter. */
export function AddFilter(props: {
  filters: Filters
  onApply: (filters: Filters) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <FilterEditor
      {...props}
      trigger={
        <button type="button" className="analytik-pill analytik-add-filter">
          <Icon name="filter" />
          {t('Add filter')}
        </button>
      }
    />
  )
}
