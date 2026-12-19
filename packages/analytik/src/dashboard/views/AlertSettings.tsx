import { type SubmitEvent, useState } from 'react'

import type { AlertRule } from '../../shared/types'
import { useDashboard } from '../context'
import { msg, t } from '../i18n'
import { Actions, Card, Field, useOutcome } from '../ui'
import { Select, type SelectOption } from '../ui/select'

const MAX_RULES = 10

const METRICS: SelectOption<AlertRule['metric']>[] = [
  { value: 'visitors', label: msg('Visitors') },
  { value: 'goal', label: msg('A goal') },
]
const WINDOWS: SelectOption<AlertRule['window']>[] = [
  { value: 'hour', label: msg('The last hour') },
  { value: 'day', label: msg('The last day') },
]
const DIRECTIONS: SelectOption<AlertRule['direction']>[] = [
  { value: 'up', label: msg('Rises by') },
  { value: 'down', label: msg('Falls by') },
]

const translated = <T extends string>(options: SelectOption<T>[]) => options.map((o) => ({ ...o, label: t(o.label) }))

const NEW_RULE: AlertRule = { metric: 'visitors', window: 'hour', direction: 'up', percent: 100, minimum: 20 }

/** Rules that send an email or a webhook when visitors or a goal jump or drop against a week earlier. */
export function AlertSettings() {
  const { client, site, onSiteChange } = useDashboard()
  const [rows, setRows] = useState(site.alertRules)
  const [outcome, run] = useOutcome()
  const update = (index: number, change: Partial<AlertRule>): void =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  const submit = (event: SubmitEvent): void => {
    event.preventDefault()
    // A goal rule without a name is a row left unfinished, not a mistake worth refusing the save for.
    const alertRules = rows.filter((row) => row.metric !== 'goal' || row.goal?.trim())
    run(client.updateSite(site.id, { alertRules }).then(onSiteChange), t('Settings saved'))
  }
  // An emptied field holds 0, which is shown as empty.
  const number = (index: number, value: number, key: 'percent' | 'minimum', label: string, max?: number) => (
    <Field label={label}>
      <input
        className="analytik-input"
        type="number"
        min={1}
        max={max}
        step={1}
        inputMode="numeric"
        required
        value={value === 0 ? '' : value}
        onChange={(e) => update(index, { [key]: Math.trunc(Number(e.target.value)) })}
      />
    </Field>
  )
  return (
    <Card
      title={t('Alerts')}
      description={t(
        'Compared with the same hour or day a week earlier. Each alert is sent at most once a day, by email and to webhooks that take alerts.',
      )}
    >
      <form className="analytik-form" onSubmit={submit}>
        {rows.length === 0 && <p className="analytik-empty">{t('No alerts yet')}</p>}
        <div className="analytik-target-rows">
          {rows.map((row, index) => (
            <fieldset key={index} className="analytik-target-row">
              <legend className="analytik-sr-only">{t('Alert {number}', { number: index + 1 })}</legend>
              <Select
                label={t('Watch')}
                value={row.metric}
                options={translated(METRICS)}
                onChange={(metric) => update(index, { metric })}
              />
              {row.metric === 'goal' && (
                <Field label={t('Goal name')}>
                  <input
                    className="analytik-input"
                    value={row.goal ?? ''}
                    maxLength={100}
                    placeholder="signup"
                    onChange={(e) => update(index, { goal: e.target.value })}
                  />
                </Field>
              )}
              <Select
                label={t('Over')}
                value={row.window}
                options={translated(WINDOWS)}
                onChange={(window) => update(index, { window })}
              />
              <Select
                label={t('Change')}
                value={row.direction}
                options={translated(DIRECTIONS)}
                onChange={(direction) => update(index, { direction })}
              />
              {number(index, row.percent, 'percent', t('Percent'), row.direction === 'down' ? 100 : 10_000)}
              {number(index, row.minimum, 'minimum', t('At least before'))}
              <button
                type="button"
                className="analytik-button"
                aria-label={t('Remove alert {number}', { number: index + 1 })}
                onClick={() => setRows(rows.filter((_, i) => i !== index))}
              >
                {t('Remove')}
              </button>
            </fieldset>
          ))}
        </div>
        <p className="analytik-field-hint">
          {t('An alert stays quiet while the earlier number is below "At least before".')}
        </p>
        <Actions outcome={outcome}>
          <button
            type="button"
            className="analytik-button"
            disabled={rows.length >= MAX_RULES}
            onClick={() => setRows([...rows, { ...NEW_RULE }])}
          >
            {t('Add an alert')}
          </button>
          <button type="submit" className="analytik-button" data-variant="primary">
            {t('Save')}
          </button>
        </Actions>
      </form>
    </Card>
  )
}
