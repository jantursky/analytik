import { motion } from 'motion/react'
import { type SubmitEvent, useState } from 'react'

import type { Funnel, FunnelResult, FunnelStep } from '../../shared/types'
import { requestKey, useDashboard } from '../context'
import { useResource } from '../data'
import { formatNumber, formatPercent } from '../format'
import { msg, t } from '../i18n'
import { Card, ConfirmButton, ErrorNote, Field, Status } from '../ui'
import { EASE, View } from '../ui/motion'
import { Select, type SelectOption } from '../ui/select'

function FunnelSteps({ funnel }: { funnel: Funnel }) {
  const { client, site, query } = useDashboard()
  const result = useResource<FunnelResult>(requestKey('funnel', site.id, funnel.id, query), () =>
    client.funnel(site.id, funnel.id, query),
  )
  const first = result.data?.steps[0]?.visitors ?? 0
  return (
    <Status skeleton="list" loading={result.loading} error={result.error} onRetry={result.reload}>
      <ol className="analytik-funnel" aria-label={t('{name} steps', { name: funnel.name })}>
        {result.data?.steps.map((step, i) => {
          const share = first ? step.visitors / first : 0
          return (
            <li key={`${i}-${step.match}`}>
              <motion.span
                className="analytik-funnel-bar"
                initial={{ width: 0 }}
                animate={{ width: `${share * 100}%` }}
                transition={{ duration: 0.7, ease: EASE, delay: i * 0.08 }}
                aria-hidden="true"
              />
              <span className="analytik-bar-label">
                {i + 1}. {step.match}
              </span>
              <span className="analytik-bar-value">
                {formatNumber(step.visitors)} · {formatPercent(share)}
                {step.dropOff != null && i > 0 && (
                  <span className="analytik-muted">
                    {' '}
                    · {t('{percent} dropped', { percent: formatPercent(step.dropOff) })}
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ol>
      {result.data?.truncated && (
        <p className="analytik-muted" role="note">
          {t('This funnel matched more events than can be read at once, so its numbers are lower than the real ones.')}
        </p>
      )}
    </Status>
  )
}

const emptyStep = (): FunnelStep => ({ type: 'page', match: '' })

const STEP_TYPES: SelectOption<FunnelStep['type']>[] = [
  { value: 'page', label: msg('Page') },
  { value: 'goal', label: msg('Goal') },
]

function FunnelForm({ onCreated }: { onCreated: (funnel: Funnel) => void }) {
  const { client, site } = useDashboard()
  const [name, setName] = useState('')
  const [steps, setSteps] = useState<FunnelStep[]>([emptyStep(), emptyStep()])
  const [error, setError] = useState('')
  const update = (index: number, patch: Partial<FunnelStep>): void =>
    setSteps(steps.map((s, i) => (i === index ? { ...s, ...patch } : s)))

  const submit = (event: SubmitEvent): void => {
    event.preventDefault()
    const valid = steps.filter((s) => s.match.trim())
    if (valid.length < 2) {
      setError(t('A funnel needs at least two steps.'))
      return
    }
    client.createFunnel(site.id, { name: name.trim(), steps: valid }).then(
      (funnel) => {
        setName('')
        setSteps([emptyStep(), emptyStep()])
        setError('')
        onCreated(funnel)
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
        <fieldset key={i} className="analytik-row">
          <legend className="analytik-sr-only">{t('Step {number}', { number: i + 1 })}</legend>
          <Select
            label={t('Step {number}', { number: i + 1 })}
            value={step.type}
            options={STEP_TYPES.map((o) => ({ ...o, label: t(o.label) }))}
            onChange={(type) => update(i, { type })}
          />
          <Field label={step.type === 'page' ? t('Path (trailing * matches a prefix)') : t('Goal name')}>
            <input
              className="analytik-input"
              value={step.match}
              placeholder={step.type === 'page' ? '/pricing' : 'signup'}
              onChange={(e) => update(i, { match: e.target.value })}
            />
          </Field>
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
        </fieldset>
      ))}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="analytik-actions">
        <button type="button" className="analytik-button" onClick={() => setSteps([...steps, emptyStep()])}>
          {t('Add step')}
        </button>
        <button type="submit" className="analytik-button" data-variant="primary">
          {t('Create funnel')}
        </button>
      </div>
    </form>
  )
}

export function Funnels() {
  const { client, site, readOnly } = useDashboard()
  const funnels = useResource<Funnel[]>(requestKey('funnels', site.id), () => client.funnels(site.id))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const list = funnels.data ?? []
  const selected = list.find((f) => f.id === selectedId) ?? list[0]

  return (
    <View>
      <Status loading={funnels.loading && !funnels.data} error={funnels.error} onRetry={funnels.reload}>
        {selected ? (
          <Card
            title={selected.name}
            actions={
              <div className="analytik-actions">
                {list.length > 1 && (
                  <Select
                    label={t('Funnel')}
                    hideLabel
                    className="analytik-pill"
                    value={selected.id}
                    options={list.map((f) => ({ value: f.id, label: f.name }))}
                    onChange={setSelectedId}
                  />
                )}
                {!readOnly && (
                  <ConfirmButton
                    label={t('Delete')}
                    title={t('Delete the funnel “{name}”?', { name: selected.name })}
                    description={t('The funnel definition is removed. The visits and events it counted stay.')}
                    confirmLabel={t('Delete funnel')}
                    onConfirm={() => void client.deleteFunnel(site.id, selected.id).then(funnels.reload)}
                  />
                )}
              </div>
            }
          >
            <FunnelSteps funnel={selected} />
          </Card>
        ) : (
          <p className="analytik-empty">
            {readOnly ? t('No funnels yet.') : t('No funnels yet. Create one to see where visitors drop off.')}
          </p>
        )}
      </Status>
      {!readOnly && (
        <Card title={t('New funnel')}>
          <FunnelForm
            onCreated={(funnel) => {
              setSelectedId(funnel.id)
              funnels.reload()
            }}
          />
        </Card>
      )}
    </View>
  )
}
