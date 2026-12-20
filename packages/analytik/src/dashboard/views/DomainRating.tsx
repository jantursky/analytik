import { useEffect, useState } from 'react'

import type { DomainRatingStatus } from '../../shared/types'
import { useDashboard } from '../context'
import { formatDateTime } from '../format'
import { t } from '../i18n'
import { Icon } from '../icons'
import { Actions, Card, type Outcome } from '../ui'

/**
 * The site's Ahrefs Domain Rating, read once a day by the server, with a button to check it again. Off unless the
 * server has an Ahrefs API key.
 */
export function DomainRating() {
  const { client, site, onSiteChange } = useDashboard()
  // Which site the answer belongs to, so a site switch shows nothing until its own answer comes.
  const [answer, setAnswer] = useState<{ siteId: string; enabled: boolean }>()
  const enabled = answer?.siteId === site.id ? answer.enabled : undefined
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>()
  const fail = (error: unknown): void =>
    setOutcome({ ok: false, text: error instanceof Error ? error.message : String(error) })

  useEffect(() => {
    let live = true
    client.domainRating(site.id).then(
      (status) => live && setAnswer({ siteId: site.id, enabled: status.enabled }),
      () => live && setAnswer({ siteId: site.id, enabled: false }),
    )
    return () => {
      live = false
    }
  }, [client, site.id])

  if (enabled === undefined) return null

  const check = (): void => {
    setBusy(true)
    setOutcome(undefined)
    client
      .checkDomainRating(site.id)
      .then((status: DomainRatingStatus) => {
        onSiteChange(status.site)
        setOutcome({ ok: true, text: t('Domain rating updated') })
      }, fail)
      .finally(() => setBusy(false))
  }

  return (
    <Card
      title={t('Domain rating')}
      description={
        enabled
          ? t('Ahrefs’ Domain Rating, from 0 to 100, read once a day. Domain Rating by Ahrefs (ahrefs.com).')
          : t('Set an Ahrefs API key on the server to show the domain rating.')
      }
    >
      {enabled && (
        <p>
          <span className="analytik-rating-value">
            {site.domainRating != null ? Math.round(site.domainRating) : '–'}
          </span>{' '}
          <span className="analytik-muted">
            {site.domainRatingAt
              ? t('Checked {when}', { when: formatDateTime(site.domainRatingAt, site.timezone) })
              : t('Not checked yet')}
          </span>
        </p>
      )}
      {enabled && (
        <Actions outcome={outcome}>
          <button type="button" className="analytik-button" aria-busy={busy} disabled={busy} onClick={check}>
            <span className="analytik-button-icon" data-busy={busy ? '' : undefined}>
              <Icon name="refresh" />
            </span>
            {t('Check again')}
          </button>
        </Actions>
      )}
    </Card>
  )
}
