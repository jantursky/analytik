import { type SubmitEvent, useState } from 'react'

import type { BreakdownRow, Dimension, Funnel, FunnelCondition, FunnelStep } from '../../shared/types'
import { requestKey, useDashboard } from '../context'
import { useResource } from '../data'
import { msg, t } from '../i18n'
import { ErrorNote, Field } from '../ui'
import { Autocomplete } from '../ui/autocomplete'
import { Select, type SelectOption } from '../ui/select'
import { Switch } from '../ui/switch'

const emptyStep = (): FunnelStep => ({ type: 'page', match: '' })

const STEP_TYPES: SelectOption<FunnelStep['type']>[] = [
  { value: 'page', label: msg('Page') },
  { value: 'goal', label: msg('Goal') },
]

const MAX_STEPS = 10
const MAX_CONDITIONS = 3

/** The paths or goal names recorded in the range on screen, most visited first. */
function useRecorded(dimension: Dimension): string[] {
  const { client, site, query } = useDashboard()
  const rows = useResource<BreakdownRow[]>(requestKey('funnel-suggestions', site.id, dimension, query), () =>
    client.breakdown(site.id, dimension, query),
  )
  return (rows.data ?? []).map((row) => row.key).filter(Boolean)
}

function Conditions({
  step,
  number,
  onChange,
}: {
  step: FunnelStep
  number: number
  onChange: (props: FunnelCondition[]) => void
}) {
  const props = step.props ?? []
  const update = (index: number, patch: Partial<FunnelCondition>): void =>
    onChange(props.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  return (
    <>
      {props.map((condition, i) => (
        <div key={i} className="analytik-row analytik-funnel-condition">
          <Field label={t('Property')}>
            <input
              className="analytik-input"
              value={condition.key}
              maxLength={64}
              placeholder="plan"
              onChange={(e) => update(i, { key: e.target.value })}
            />
          </Field>
          <Field label={t('Value')}>
            <input
              className="analytik-input"
              value={condition.value}
              maxLength={500}
              placeholder="pro"
              onChange={(e) => update(i, { value: e.target.value })}
            />
          </Field>
          <button
            type="button"
            className="analytik-button"
            aria-label={t('Remove condition {number} of step {step}', { number: i + 1, step: number })}
            onClick={() => onChange(props.filter((_, j) => j !== i))}
          >
            {t('Remove')}
          </button>
        </div>
      ))}
      {props.length < MAX_CONDITIONS && (
        <button
          type="button"
          className="analytik-button analytik-funnel-add-condition"
          aria-label={t('Add condition to step {number}', { number })}
          onClick={() => onChange([...props, { key: '', value: '' }])}
        >
          {t('Add condition')}
        </button>
      )}
    </>
  )
}

/** Creates a funnel, or changes the one given. */
export function FunnelForm({
  funnel,
  onSaved,
  onCancel,
}: {
  funnel?: Funnel
  onSaved: (funnel: Funnel) => void
  onCancel?: () => void
}) {
  const { client, site } = useDashboard()
  const [name, setName] = useState(funnel?.name ?? '')
  const [strict, setStrict] = useState(funnel?.strict === true)
  const [steps, setSteps] = useState<FunnelStep[]>(funnel?.steps ?? [emptyStep(), emptyStep()])
  const [error, setError] = useState('')
  const paths = useRecorded('page')
  const goals = useRecorded('goal')
  const update = (index: number, patch: Partial<FunnelStep>): void =>
    setSteps(steps.map((s, i) => (i === index ? { ...s, ...patch } : s)))

  const submit = (event: SubmitEvent): void => {
    event.preventDefault()
    // A condition row left empty is not a mistake worth refusing the save for.
    const valid = steps
      .filter((s) => s.match.trim())
      .map(({ type, match, props = [] }): FunnelStep => {
        const conditions = props.filter((p) => p.key.trim() || p.value)
        return {
          type,
          match,
          ...(conditions.length > 0 && { props: conditions.map((p) => ({ key: p.key.trim(), value: p.value })) }),
        }
      })
    if (valid.length < 2) {
      setError(t('A funnel needs at least two steps.'))
      return
    }
    const input = { name: name.trim(), steps: valid, ...((strict || funnel) && { strict }) }
    const saved = funnel ? client.updateFunnel(site.id, funnel.id, input) : client.createFunnel(site.id, input)
    saved.then(
      (result) => {
        if (!funnel) {
          setName('')
          setStrict(false)
          setSteps([emptyStep(), emptyStep()])
        }
        setError('')
        onSaved(result)
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    )
  }

  return (
    <form className="analytik-form" onSubmit={submit}>
      <Field label={t('Funnel name')}>
        <input className="analytik-input" value={name} onChange={(e) => setName(e.target.value)} required />
      </Field>
      {steps.map((step, i) => (
        <fieldset key={i} className="analytik-funnel-step">
          <legend className="analytik-sr-only">{t('Step {number}', { number: i + 1 })}</legend>
          <div className="analytik-row">
            <Select
              label={t('Step {number}', { number: i + 1 })}
              value={step.type}
              options={STEP_TYPES.map((o) => ({ ...o, label: t(o.label) }))}
              onChange={(type) => update(i, { type })}
            />
            <Autocomplete
              label={step.type === 'page' ? t('Path (trailing * matches a prefix)') : t('Goal name')}
              value={step.match}
              options={step.type === 'page' ? paths : goals}
              maxLength={500}
              placeholder={step.type === 'page' ? '/pricing' : 'signup'}
              onChange={(match) => update(i, { match })}
            />
            {steps.length > 2 && (
              <button
                type="button"
                className="analytik-button"
                onClick={() => setSteps(steps.filter((_, j) => j !== i))}
                aria-label={t('Remove step {number}', { number: i + 1 })}
              >
                {t('Remove')}
              </button>
            )}
          </div>
          <Conditions step={step} number={i + 1} onChange={(props) => update(i, { props })} />
        </fieldset>
      ))}
      <Switch checked={strict} onChange={setStrict}>
        {t('Strict order: each step must be the very next page view or goal')}
      </Switch>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="analytik-actions">
        <button
          type="button"
          className="analytik-button"
          disabled={steps.length >= MAX_STEPS}
          onClick={() => setSteps([...steps, emptyStep()])}
        >
          {t('Add step')}
        </button>
        {onCancel && (
          <button type="button" className="analytik-button" onClick={onCancel}>
            {t('Cancel')}
          </button>
        )}
        <button type="submit" className="analytik-button" data-variant="primary">
          {funnel ? t('Save funnel') : t('Create funnel')}
        </button>
      </div>
    </form>
  )
}
