import { motion } from 'motion/react'
import { useState } from 'react'

import type { Funnel, FunnelResult } from '../../shared/types'
import { requestKey, useDashboard } from '../context'
import { useResource } from '../data'
import { formatNumber, formatPercent } from '../format'
import { t } from '../i18n'
import { Card, ConfirmButton, DeltaBadge, Status } from '../ui'
import { EASE, View } from '../ui/motion'
import { Select } from '../ui/select'
import { FunnelForm } from './FunnelForm'

function FunnelSteps({ funnel }: { funnel: Funnel }) {
  const { client, site, query } = useDashboard()
  const result = useResource<FunnelResult>(requestKey('funnel', site.id, funnel.id, query), () =>
    client.funnel(site.id, funnel.id, query),
  )
  const first = result.data?.steps[0]?.visitors ?? 0
  const earlier = result.data?.steps[0]?.previous ?? 0
  return (
    <Status skeleton="list" loading={result.loading} error={result.error} onRetry={result.reload}>
      <ol className="analytik-funnel" aria-label={t('{name} steps', { name: funnel.name })}>
        {result.data?.steps.map((step, i) => {
          const share = first ? step.visitors / first : 0
          const conditions = funnel.steps[i]?.props ?? []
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
                {conditions.length > 0 && (
                  <span className="analytik-muted"> ({conditions.map((c) => `${c.key} = ${c.value}`).join(', ')})</span>
                )}
              </span>
              <span className="analytik-bar-value">
                {formatNumber(step.visitors)} · {formatPercent(share)}
                {step.dropOff != null && i > 0 && (
                  <span className="analytik-muted">
                    {' '}
                    · {t('{percent} dropped', { percent: formatPercent(step.dropOff) })}
                  </span>
                )}
                {step.previous !== undefined && (
                  <span className="analytik-funnel-previous analytik-muted">
                    {t('before: {count} · {percent}', {
                      count: formatNumber(step.previous),
                      percent: formatPercent(earlier ? step.previous / earlier : 0),
                    })}
                    <DeltaBadge change={step.previous ? (step.visitors - step.previous) / step.previous : null} />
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

export function Funnels() {
  const { client, site, readOnly } = useDashboard()
  const funnels = useResource<Funnel[]>(requestKey('funnels', site.id), () => client.funnels(site.id))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  // Counts the saves, so the steps are read again after an edit.
  const [saves, setSaves] = useState(0)
  const list = funnels.data ?? []
  const selected = list.find((f) => f.id === selectedId) ?? list[0]

  const editing = !readOnly && selected?.id === editingId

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
                {!readOnly && !editing && (
                  <button type="button" className="analytik-button" onClick={() => setEditingId(selected.id)}>
                    {t('Edit')}
                  </button>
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
            {editing ? (
              <FunnelForm
                key={selected.id}
                funnel={selected}
                onCancel={() => setEditingId(null)}
                onSaved={() => {
                  setEditingId(null)
                  setSaves(saves + 1)
                  funnels.reload()
                }}
              />
            ) : (
              <FunnelSteps key={`${selected.id}-${saves}`} funnel={selected} />
            )}
          </Card>
        ) : (
          <p className="analytik-empty">
            {readOnly ? t('No funnels yet.') : t('No funnels yet. Create one to see where visitors drop off.')}
          </p>
        )}
      </Status>
      {!readOnly && !editing && (
        <Card title={t('New funnel')}>
          <FunnelForm
            onSaved={(funnel) => {
              setSelectedId(funnel.id)
              funnels.reload()
            }}
          />
        </Card>
      )}
    </View>
  )
}
