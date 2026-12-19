import { motion } from 'motion/react'
import { type ReactNode, useState } from 'react'

import type { BreakdownRow, Funnel, FunnelResult, Page, Payment, Realtime as RealtimeData } from '../../shared/types'
import { requestKey, useDashboard } from '../context'
import { CopyId, pageUrl } from '../copy-id'
import { liveSignature, usePolling, useResource } from '../data'
import { formatAgo, formatMoney, formatNumber, formatPercent } from '../format'
import { Icon, type IconName } from '../icons'
import { msg, t } from '../i18n'
import { Card, DeltaBadge, StatTile, Status, LastUpdated } from '../ui'
import { AnimatedNumber, EASE, rise } from '../ui/motion'
import { BreakdownCard } from './Breakdown'
import { Visitor } from './cells'
import { exactMetric, formatMetric, METRICS, type MetricKey } from './metrics'
import { SummaryBlock } from './SummaryBlock'
import { GoalTargets } from './Targets'
import { TrafficHeatmap } from './TrafficHeatmap'
import { Vitals } from './Vitals'
import { useOverview } from './useOverview'
import { describeEvent } from './Realtime'

/** Where a block sits in the picker. */
export type BlockCategory = 'Traffic' | 'Content' | 'Audience' | 'Revenue' | 'Live'

export interface BlockType {
  name: string
  description: string
  category: BlockCategory
  /** Spans both columns when added. */
  wide: boolean
  /** Has its own settings while the overview is customized, so it stays clickable then. */
  configurable?: boolean
  render: (props: BlockProps) => ReactNode
}

export interface BlockProps {
  /** The overview is being customized. */
  editing: boolean
}

const KPI_TILES: readonly { key: MetricKey; icon: IconName }[] = [
  { key: 'visitors', icon: 'visitors' },
  { key: 'pageviews', icon: 'page' },
  { key: 'sessions', icon: 'clock' },
  { key: 'revenue', icon: 'coin' },
]

/** Four headline numbers on their own tiles, each with an icon and its trend over the period. */
function KeyNumbersBlock() {
  const { site } = useDashboard()
  const { overview, series } = useOverview()
  const data = overview.data
  const points = series.data ?? []
  const currency = data?.currency ?? site.currency
  const tiles = KPI_TILES.map(({ key, icon }) => ({
    key,
    icon,
    label: t(METRICS[key].label),
    format: formatMetric(key, currency),
    exact: exactMetric(key, currency),
    trend: points.map((p) => p[key]),
  }))
  return (
    <motion.section className="analytik-kpis" aria-label={t('Key numbers')} variants={rise}>
      <Status skeleton="stats" loading={overview.loading && !data} error={overview.error} onRetry={overview.reload}>
        {data &&
          tiles.map((tile) => (
            <div key={tile.key} className="analytik-card analytik-kpi">
              <span className="analytik-kpi-icon" aria-hidden="true">
                <Icon name={tile.icon} />
              </span>
              <StatTile
                label={tile.label}
                delta={data[tile.key]}
                format={tile.format}
                exact={tile.exact}
                trend={tile.trend}
              />
            </div>
          ))}
      </Status>
    </motion.section>
  )
}

/** Each channel with its visitors, how many converted and what they paid: a table rather than bars. */
function ChannelTableBlock() {
  const { client, site, query, addFilter } = useDashboard()
  const rows = useResource<BreakdownRow[]>(requestKey('breakdown', site.id, 'channel', query), () =>
    client.breakdown(site.id, 'channel', query),
  )
  const list = rows.data ?? []
  return (
    <Card title={t('Channel performance')}>
      <Status skeleton="list" loading={rows.loading && !rows.data} error={rows.error} onRetry={rows.reload}>
        {list.length ? (
          <div className="analytik-table-wrap">
            <table className="analytik-table analytik-compact">
              <thead>
                <tr>
                  <th scope="col">{t('Channel')}</th>
                  <th scope="col" className="analytik-num">
                    {t('Visitors')}
                  </th>
                  <th scope="col" className="analytik-num">
                    {t('Converted')}
                  </th>
                  <th scope="col" className="analytik-num">
                    {t('Revenue')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, 8).map((row) => (
                  <tr key={row.key}>
                    <td>
                      <button type="button" className="analytik-link-row" onClick={() => addFilter('channel', row.key)}>
                        {row.key || t('(none)')}
                      </button>
                    </td>
                    <td className="analytik-num">{formatNumber(row.visitors)}</td>
                    <td className="analytik-num">{formatPercent(row.conversionRate)}</td>
                    <td className="analytik-num">{row.revenue ? formatMoney(row.revenue, site.currency) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="analytik-empty">{t('Nothing recorded in this period')}</p>
        )}
      </Status>
    </Card>
  )
}

const DONUT_COLOURS = ['var(--analytik-series-1)', 'var(--analytik-series-2)', 'var(--analytik-series-3)']
const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** Visitors by device type as a ring, with the share of each. */
function DeviceSplitBlock() {
  const { client, site, query } = useDashboard()
  const rows = useResource<BreakdownRow[]>(requestKey('breakdown', site.id, 'device', query), () =>
    client.breakdown(site.id, 'device', query),
  )
  const list = (rows.data ?? []).slice(0, 3)
  const total = list.reduce((sum, row) => sum + row.visitors, 0)
  const lengths = list.map((row) => (total ? (row.visitors / total) * CIRCUMFERENCE : 0))
  const starts = lengths.map((_, index) => lengths.slice(0, index).reduce((sum, length) => sum + length, 0))
  return (
    <Card title={t('Device split')}>
      <Status skeleton="list" loading={rows.loading && !rows.data} error={rows.error} onRetry={rows.reload}>
        {total ? (
          <div className="analytik-donut">
            <svg viewBox="0 0 100 100" role="img" aria-label={t('Visitors by device')}>
              <circle className="analytik-donut-track" cx="50" cy="50" r={RADIUS} />
              {list.map((row, index) => {
                const length = lengths[index] ?? 0
                return (
                  <motion.circle
                    key={row.key}
                    cx="50"
                    cy="50"
                    r={RADIUS}
                    stroke={DONUT_COLOURS[index]}
                    strokeDashoffset={-(starts[index] ?? 0)}
                    initial={{ strokeDasharray: `0 ${CIRCUMFERENCE}` }}
                    animate={{ strokeDasharray: `${Math.max(length - 2, 0)} ${CIRCUMFERENCE}` }}
                    transition={{ duration: 0.7, ease: EASE, delay: index * 0.08 }}
                  />
                )
              })}
            </svg>
            <ul className="analytik-legend-list">
              {list.map((row, index) => (
                <li key={row.key}>
                  <span className="analytik-marker" style={{ background: DONUT_COLOURS[index] }} aria-hidden="true" />
                  {row.key || t('Unknown')}
                  <strong>{formatPercent(row.visitors / total)}</strong>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="analytik-empty">{t('Nothing recorded in this period')}</p>
        )}
      </Status>
    </Card>
  )
}

/** Revenue divided by orders, against the previous period. */
function OrderValueBlock() {
  const { site } = useDashboard()
  const { overview } = useOverview()
  const data = overview.data
  const value = data?.orders.value ? data.revenue.value / data.orders.value : 0
  const previous = data?.orders.previous ? data.revenue.previous / data.orders.previous : null
  const change = previous ? (value - previous) / previous : null
  return (
    <Card title={t('Average order value')}>
      <Status skeleton="stats" loading={overview.loading && !data} error={overview.error} onRetry={overview.reload}>
        {data && (
          <div className="analytik-big-number">
            <span className="analytik-kpi-icon" aria-hidden="true">
              <Icon name="coin" />
            </span>
            <strong>{data.orders.value ? formatMoney(Math.round(value), data.currency || site.currency) : '—'}</strong>
            <span className="analytik-muted">
              {t('{count, plural, one {from # order} other {from # orders}}', { count: data.orders.value })}
            </span>
            <DeltaBadge change={change} />
          </div>
        )}
      </Status>
    </Card>
  )
}

/** The latest payments: who, how much, how long ago. */
function RecentPaymentsBlock() {
  const { client, site, query, openView } = useDashboard()
  const payments = useResource<Page<Payment>>(requestKey('recent-payments', site.id, query), () =>
    client.payments(site.id, { ...query, limit: 5 }),
  )
  const [now] = useState(() => Date.now())
  const list = payments.data?.items ?? []
  return (
    <Card
      title={t('Recent payments')}
      actions={
        openView && (
          <button type="button" className="analytik-link" onClick={() => openView('revenue')}>
            {t('View all')}
          </button>
        )
      }
    >
      <Status
        skeleton="list"
        loading={payments.loading && !payments.data}
        error={payments.error}
        onRetry={payments.reload}
      >
        {list.length ? (
          <ul className="analytik-feed-list">
            {list.map((p) => (
              <li key={p.id}>
                <Visitor
                  id={p.customerId ?? p.email ?? p.id}
                  label={p.name ?? p.email ?? p.customerId ?? <span className="analytik-muted">{t('Anonymous')}</span>}
                />
                <span className="analytik-feed-meta">
                  <strong data-refund={p.kind === 'refund' ? '' : undefined}>
                    {formatMoney(p.amount, p.currency)}
                  </strong>
                  <span className="analytik-muted">{formatAgo(p.ts, now)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="analytik-empty">{t('No payments in this period')}</p>
        )}
      </Status>
    </Card>
  )
}

/** The first funnel, as bars with the visitors lost at each step shaded. */
function FunnelBlock() {
  const { client, site, query, openView } = useDashboard()
  const funnels = useResource<Funnel[]>(requestKey('funnels', site.id), () => client.funnels(site.id))
  const first = funnels.data?.[0]
  const result = useResource<FunnelResult | null>(requestKey('funnel-block', site.id, first?.id, query), () =>
    first ? client.funnel(site.id, first.id, query) : Promise.resolve(null),
  )
  const steps = result.data?.steps ?? []
  const top = Math.max(steps[0]?.visitors ?? 0, 1)
  return (
    <Card title={first ? t('Funnel: {name}', { name: first.name }) : t('Funnel')}>
      <Status
        loading={funnels.loading && !funnels.data}
        error={funnels.error ?? result.error}
        onRetry={funnels.error ? funnels.reload : result.reload}
      >
        {first ? (
          <ol className="analytik-funnel-bars">
            {steps.map((step, index) => (
              <li key={`${step.match}-${index}`}>
                <span className="analytik-funnel-name">{step.match}</span>
                <span className="analytik-funnel-track">
                  <motion.span
                    className="analytik-funnel-value"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: step.visitors / top }}
                    transition={{ duration: 0.6, ease: EASE, delay: index * 0.06 }}
                  />
                </span>
                <strong>{formatNumber(step.visitors)}</strong>
              </li>
            ))}
          </ol>
        ) : (
          <div className="analytik-empty">
            <p>{t('No funnels yet')}</p>
            {openView && (
              <button type="button" className="analytik-button" onClick={() => openView('funnels')}>
                {t('Create a funnel')}
              </button>
            )}
          </div>
        )}
      </Status>
    </Card>
  )
}

const LIVE_REFRESH_MS = 30_000
const QUIET_LIVE_REFRESH_MS = 120_000

/** Who is on the site now and the last few things they did. */
function LiveBlock() {
  const { client, site, openView } = useDashboard()
  const live = useResource<RealtimeData>(requestKey('realtime', site.id), () => client.realtime(site.id))
  const [now, setNow] = useState(() => Date.now())
  const { reload } = live
  usePolling(
    () => {
      setNow(Date.now())
      reload()
    },
    liveSignature(live.data),
    LIVE_REFRESH_MS,
    QUIET_LIVE_REFRESH_MS,
  )
  const data = live.data
  return (
    <Card
      title={t('Live now')}
      actions={
        openView && (
          <button type="button" className="analytik-link" onClick={() => openView('realtime')}>
            {t('Open map')}
          </button>
        )
      }
    >
      <Status
        skeleton="list"
        loading={live.loading && !data}
        error={data ? undefined : live.error}
        onRetry={live.reload}
      >
        <LastUpdated at={live.updatedAt} failed={!!live.error} />
        {data && (
          <>
            <p className="analytik-live-count">
              <span className="analytik-live-dot" data-idle={data.online ? undefined : ''} aria-hidden="true" />
              <strong className="analytik-stat-value">
                <AnimatedNumber value={data.online} format={formatNumber} />
              </strong>
              {` ${t('{count, plural, one {visitor right now} other {visitors right now}}', { count: data.online })}`}
            </p>
            <ul className="analytik-feed-list">
              {data.recent.slice(0, 5).map((event, index) => {
                const { who, action, target } = describeEvent(event)
                const url = event.type === 'goal' ? null : pageUrl(site.domain, target)
                return (
                  <li key={`${event.ts}-${index}`}>
                    <span>
                      {who} {action} <strong>{target || '—'}</strong>
                      {url && (
                        <span className="analytik-cell-actions">
                          <CopyId text={url} label={t('Copy URL')} />
                        </span>
                      )}
                    </span>
                    <span className="analytik-muted">{formatAgo(event.ts, now)}</span>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </Status>
    </Card>
  )
}

/** Every block the overview can show. The first six make up the default layout. */
export const BLOCKS = {
  summary: {
    name: msg('Summary and chart'),
    description: msg('The headline numbers over a chart; click a number to plot it.'),
    category: 'Traffic',
    wide: true,
    configurable: true,
    render: ({ editing }) => <SummaryBlock editing={editing} />,
  },
  sources: {
    name: msg('Acquisition'),
    description: msg('Channels, referrers, campaigns and search terms.'),
    category: 'Traffic',
    wide: false,
    render: () => (
      <BreakdownCard title={t('Acquisition')} dimensions={['channel', 'referrer', 'campaign', 'term']} limit={8} />
    ),
  },
  locations: {
    name: msg('Geography'),
    description: msg('Countries, regions and cities.'),
    category: 'Audience',
    wide: false,
    render: () => (
      <BreakdownCard title={t('Geography')} dimensions={['country', 'region', 'city', 'language']} limit={8} />
    ),
  },
  pages: {
    name: msg('Pages'),
    description: msg('Top pages, where visits start and end, and outbound links.'),
    category: 'Content',
    wide: false,
    render: () => (
      <BreakdownCard title={t('Pages')} dimensions={['page', 'entry', 'exit', 'hostname', 'outbound']} limit={8} />
    ),
  },
  technology: {
    name: msg('Devices'),
    description: msg('Browsers, operating systems and device types.'),
    category: 'Audience',
    wide: false,
    render: () => (
      <BreakdownCard
        title={t('Devices')}
        dimensions={['browser', 'browser_version', 'os', 'os_version', 'device', 'screen']}
        limit={8}
      />
    ),
  },
  goals: {
    name: msg('Goals'),
    description: msg('Completed goals and custom events.'),
    category: 'Content',
    wide: false,
    render: () => (
      <BreakdownCard title={t('Goals')} dimensions={['goal', 'event']} limit={8} before={<GoalTargets />} />
    ),
  },
  vitals: {
    name: msg('Core Web Vitals'),
    description: msg(
      'How fast pages load, respond and hold still for real visitors, rated for the site and each page.',
    ),
    category: 'Content',
    wide: true,
    render: () => <Vitals />,
  },
  kpis: {
    name: msg('Key numbers'),
    description: msg('Visitors, pageviews, sessions and revenue on tiles, each with its trend.'),
    category: 'Traffic',
    wide: true,
    render: () => <KeyNumbersBlock />,
  },
  heatmap: {
    name: msg('Busiest hours'),
    description: msg('Visitors by weekday and hour of the day, with the busiest slot marked.'),
    category: 'Traffic',
    wide: true,
    render: () => <TrafficHeatmap />,
  },
  campaigns: {
    name: msg('Campaigns'),
    description: msg('UTM campaigns, mediums, content and ref codes.'),
    category: 'Traffic',
    wide: false,
    render: () => (
      <BreakdownCard title={t('Campaigns')} dimensions={['campaign', 'medium', 'content', 'ref']} limit={8} />
    ),
  },
  channels: {
    name: msg('Channel performance'),
    description: msg('Visitors, conversion and revenue per channel in one table.'),
    category: 'Revenue',
    wide: false,
    render: () => <ChannelTableBlock />,
  },
  devices: {
    name: msg('Device split'),
    description: msg('Desktop, mobile and tablet visitors as a ring.'),
    category: 'Audience',
    wide: false,
    render: () => <DeviceSplitBlock />,
  },
  funnel: {
    name: msg('Funnel'),
    description: msg('Your first funnel, step by step, with the drop-off shaded.'),
    category: 'Content',
    wide: false,
    render: () => <FunnelBlock />,
  },
  'revenue-sources': {
    name: msg('Revenue by source'),
    description: msg('Which channels, sources and campaigns bring paying customers.'),
    category: 'Revenue',
    wide: false,
    render: () => (
      <BreakdownCard
        title={t('Revenue by source')}
        dimensions={['channel', 'source', 'campaign']}
        metric="revenue"
        limit={8}
      />
    ),
  },
  'revenue-countries': {
    name: msg('Revenue by country'),
    description: msg('Where paying customers are.'),
    category: 'Revenue',
    wide: false,
    render: () => <BreakdownCard title={t('Revenue by country')} dimensions={['country']} metric="revenue" limit={8} />,
  },
  'order-value': {
    name: msg('Average order value'),
    description: msg('Revenue per order, against the previous period.'),
    category: 'Revenue',
    wide: false,
    render: () => <OrderValueBlock />,
  },
  payments: {
    name: msg('Recent payments'),
    description: msg('The latest five payments and refunds.'),
    category: 'Revenue',
    wide: false,
    render: () => <RecentPaymentsBlock />,
  },
  live: {
    name: msg('Live now'),
    description: msg('Visitors on the site right now and what they just did.'),
    category: 'Live',
    wide: false,
    render: () => <LiveBlock />,
  },
} satisfies Record<string, BlockType>

export type BlockId = keyof typeof BLOCKS

export const BLOCK_IDS = Object.keys(BLOCKS) as BlockId[]
