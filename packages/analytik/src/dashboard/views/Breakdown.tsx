import { AnimatePresence, motion } from 'motion/react'
import { type ReactNode, useEffect, useState } from 'react'

import { parseTabs } from '../../shared/choices'
import type { BreakdownRow, Dimension } from '../../shared/types'
import { BarList, type BarListRow } from '../charts'
import { requestKey, useDashboard } from '../context'
import { pageUrl } from '../copy-id'
import { useResource } from '../data'
import { downloadCsv, fileName } from '../export'
import { Flag } from '../flags'
import { countryName, formatDuration, formatMoney, formatNumber } from '../format'
import { Icon } from '../icons'
import { msg, t } from '../i18n'
import { hasLogo, Logo } from '../logo'
import { usePreferences } from '../preferences'
import { Card, Status } from '../ui'
import { Tabs } from '../ui/tabs'

export const DIMENSION_LABELS: Record<Dimension, string> = {
  channel: msg('Channel'),
  source: msg('Source'),
  referrer: msg('Referrer'),
  campaign: msg('Campaign'),
  medium: msg('Medium'),
  term: msg('Term'),
  content: msg('Content'),
  ref: msg('Ref code'),
  page: msg('Page'),
  entry: msg('Entry page'),
  exit: msg('Exit page'),
  country: msg('Country'),
  region: msg('Region'),
  city: msg('City'),
  browser: msg('Browser'),
  browser_version: msg('Browser version'),
  os: msg('OS'),
  os_version: msg('OS version'),
  device: msg('Device'),
  screen: msg('Screen'),
  language: msg('Language'),
  hostname: msg('Domain'),
  event: msg('Event'),
  outbound: msg('Outbound link'),
  goal: msg('Goal'),
}

export type BreakdownMetric = 'visitors' | 'revenue'

export interface BreakdownCardProps {
  title: string
  dimensions: readonly Dimension[]
  /** Default `visitors`. */
  metric?: BreakdownMetric
  /** Rows shown before "Details" expands the list. Default 10. */
  limit?: number
  /** Shown above the tabs inside the card. */
  before?: ReactNode
}

const EXPANDED_LIMIT = 100

/** Dimensions where every session has exactly one value, so the rows add up to the whole and meters can show shares. */
const PARTS_OF_A_WHOLE = new Set<Dimension>([
  'channel',
  'source',
  'referrer',
  'campaign',
  'medium',
  'term',
  'content',
  'ref',
  'country',
  'region',
  'city',
  'browser',
  'browser_version',
  'os',
  'os_version',
  'device',
  'screen',
  'language',
  'hostname',
])

/** Dimensions whose rows are page paths or addresses, so a row can offer to copy its URL. */
const ADDRESS_DIMENSIONS = new Set<Dimension>(['page', 'entry', 'exit', 'outbound'])

function copyFor(domain: string, key: string): { copy: { text: string; label: string } } | null {
  const url = pageUrl(domain, key)
  return url ? { copy: { text: url, label: t('Copy URL') } } : null
}

/** The average time on a page and how far visitors scrolled, as one short note. */
function engagement(row: BreakdownRow): string {
  const parts: string[] = []
  if (row.avgTimeOnPage !== undefined)
    parts.push(t('{time} on page', { time: formatDuration(row.avgTimeOnPage * 1000) }))
  if (row.avgScrollDepth !== undefined) parts.push(t('{percent}% scrolled', { percent: row.avgScrollDepth }))
  return parts.join(' · ')
}

const DEVICE_ICONS = { Desktop: 'desktop', Mobile: 'mobile', Tablet: 'tablet' } as const

/** A row label: countries get their flag and English name, browsers and systems their mark, devices an icon. */
function rowLabel(dimension: Dimension, key: string): BarListRow['label'] {
  if (dimension === 'country' && key) {
    return (
      <>
        <span className="analytik-bar-icon" aria-hidden="true">
          <Flag code={key} />
        </span>
        {countryName(key)}
      </>
    )
  }
  if (!key || (dimension !== 'browser' && dimension !== 'os' && dimension !== 'device')) return undefined
  let icon
  if (dimension !== 'device')
    icon = hasLogo(key) ? <Logo name={key} /> : <Icon name={dimension === 'os' ? 'desktop' : 'globe'} />
  if (dimension === 'device' && key in DEVICE_ICONS)
    icon = <Icon name={DEVICE_ICONS[key as keyof typeof DEVICE_ICONS]} />
  // Names without a mark get a generic icon, so every name in the list starts at the same place.
  return (
    <>
      <span className="analytik-bar-icon" aria-hidden="true">
        {icon}
      </span>
      {key}
    </>
  )
}

/** A card with one tab per dimension; clicking a row filters the dashboard by it. */
export function BreakdownCard({ title, dimensions, metric = 'visitors', limit = 10, before }: BreakdownCardProps) {
  const { client, site, query, addFilter, known } = useDashboard()
  // The tab of each card is remembered with the other preferences, by the card's dimensions.
  const { values, update } = usePreferences()
  const cardId = dimensions.join(',')
  const tabs = parseTabs(values.tabs)
  const saved = dimensions.find((d) => d === tabs[cardId])
  const dimension = saved ?? dimensions[0] ?? 'page'
  const setDimension = (next: Dimension): void => update({ tabs: { ...tabs, [cardId]: next } })
  const [expanded, setExpanded] = useState(false)
  // The rows carry their dimension: while another tab loads, the previous tab's rows stay until they cross-fade.
  const rows = useResource(requestKey('breakdown', site.id, dimension, query), () =>
    client.breakdown(site.id, dimension, query).then((list) => ({ dimension, list })),
  )
  // Rows beyond the first page, loaded with "Show more"; they belong to one request and are dropped with it.
  const requestId = requestKey('breakdown', site.id, dimension, query)
  const [more, setMore] = useState<{ id: string; rows: BreakdownRow[]; done: boolean }>({
    id: '',
    rows: [],
    done: false,
  })
  const [loadingMore, setLoadingMore] = useState(false)
  const extra = more.id === requestId ? more : { id: requestId, rows: [], done: false }
  const showMore = (): void => {
    if (!rows.data) return
    setLoadingMore(true)
    client
      .breakdown(site.id, dimension, query, { offset: rows.data.list.length + extra.rows.length })
      .then((next) => setMore({ id: requestId, rows: [...extra.rows, ...next], done: next.length < EXPANDED_LIMIT }))
      .catch(() => setMore({ ...extra, id: requestId, done: true }))
      .finally(() => setLoadingMore(false))
  }
  const format = metric === 'revenue' ? (v: number) => formatMoney(v, site.currency) : formatNumber
  const shown = rows.data
  const data = [...(shown?.list ?? []), ...extra.rows].filter((r: BreakdownRow) => metric !== 'revenue' || r.revenue)
  // Shares need every row: a list cut off at the server's limit would leave out part of the whole.
  const total =
    shown && PARTS_OF_A_WHOLE.has(shown.dimension) && shown.list.length < EXPANDED_LIMIT
      ? data.reduce((sum, r) => sum + r[metric], 0)
      : undefined
  // The palette offers these values as filters without asking the server again.
  const loaded = shown?.list
  useEffect(() => {
    if (known && shown && loaded)
      known.set(
        shown.dimension,
        loaded.map((r) => r.key),
      )
  }, [known, shown, loaded])
  const heading = <span className="analytik-col-head">{metric === 'revenue' ? t('Revenue') : t('Visitors')}</span>
  const list = (
    <Status skeleton="list" loading={!shown} error={rows.error} onRetry={rows.reload}>
      <AnimatePresence mode="wait" initial={false}>
        {shown && (
          <motion.div
            key={shown.dimension}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            <BarList
              label={
                metric === 'revenue'
                  ? t('{dimension} by revenue', { dimension: t(DIMENSION_LABELS[shown.dimension]) })
                  : t('{dimension} by visitors', { dimension: t(DIMENSION_LABELS[shown.dimension]) })
              }
              rows={data.map((r) => ({
                key: r.key,
                label: rowLabel(shown.dimension, r.key),
                ...(ADDRESS_DIMENSIONS.has(shown.dimension) && copyFor(site.domain, r.key)),
                ...(r.avgTimeOnPage !== undefined || r.avgScrollDepth !== undefined ? { detail: engagement(r) } : {}),
                value: r[metric],
                ...(r.previous && { previous: r.previous[metric] }),
              }))}
              formatValue={format}
              onSelect={(key) => addFilter(shown.dimension, key)}
              limit={expanded ? Math.max(EXPANDED_LIMIT, data.length) : limit}
              metric={metric}
              total={total}
            />
            <div className="analytik-details-row">
              {data.length > limit && (
                <button
                  type="button"
                  className="analytik-details"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? t('Fewer') : t('Details')}
                </button>
              )}
              {expanded && shown.list.length >= EXPANDED_LIMIT && !extra.done && (
                <button type="button" className="analytik-details" disabled={loadingMore} onClick={showMore}>
                  {t('Show more')}
                </button>
              )}
              {data.length > 0 && (
                <button
                  type="button"
                  className="analytik-details analytik-export"
                  onClick={() =>
                    downloadCsv(fileName([site.domain, shown.dimension], 'csv'), [
                      [t(DIMENSION_LABELS[shown.dimension]), metric === 'revenue' ? t('Revenue') : t('Visitors')],
                      ...data.map((r) => [r.key, r[metric]]),
                    ])
                  }
                >
                  <Icon name="download" />
                  {t('Export CSV')}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Status>
  )
  return (
    <Card title={title} hideTitle>
      {before}
      {dimensions.length > 1 ? (
        <Tabs
          label={title}
          tabs={dimensions.map((d) => ({ value: d, label: t(DIMENSION_LABELS[d]) }))}
          value={dimension}
          onChange={setDimension}
          extra={heading}
        >
          {list}
        </Tabs>
      ) : (
        <>
          <div className="analytik-tabs-row">
            <h3>{t(DIMENSION_LABELS[dimension])}</h3>
            {heading}
          </div>
          {list}
        </>
      )}
    </Card>
  )
}
