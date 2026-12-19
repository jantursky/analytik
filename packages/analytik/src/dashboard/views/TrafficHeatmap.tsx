import { type CSSProperties, type KeyboardEvent, useRef, useState } from 'react'

import type { HeatmapResult } from '../../shared/types'
import { requestKey, useDashboard } from '../context'
import { useResource } from '../data'
import { formatNumber } from '../format'
import { languageTag, t } from '../i18n'
import { Card, Status } from '../ui'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/** Weekday names in the dashboard language, Monday first (1 January 2024 was a Monday). */
function weekdayNames(style: 'long' | 'short'): string[] {
  const format = new Intl.DateTimeFormat(languageTag(), { weekday: style, timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, day) => format.format(new Date(Date.UTC(2024, 0, 1 + day))))
}

const hourLabel = (hour: number): string => `${String(hour).padStart(2, '0')}:00`

function Grid({ result }: { result: HeatmapResult }) {
  const long = weekdayNames('long')
  const short = weekdayNames('short')
  const peak = Math.max(...result.cells.flat())
  const busiest =
    peak > 0
      ? result.cells
          .flatMap((row, day) => row.map((value, hour) => ({ day, hour, value })))
          .find((cell) => cell.value === peak)
      : undefined
  const [active, setActive] = useState({ day: busiest?.day ?? 0, hour: busiest?.hour ?? 0 })
  const grid = useRef<HTMLDivElement>(null)

  const move = (event: KeyboardEvent<HTMLElement>, day: number, hour: number) => {
    const next = { day, hour }
    switch (event.key) {
      case 'ArrowRight':
        next.hour = Math.min(23, hour + 1)
        break
      case 'ArrowLeft':
        next.hour = Math.max(0, hour - 1)
        break
      case 'ArrowDown':
        next.day = Math.min(6, day + 1)
        break
      case 'ArrowUp':
        next.day = Math.max(0, day - 1)
        break
      case 'Home':
        next.hour = 0
        break
      case 'End':
        next.hour = 23
        break
      default:
        return
    }
    event.preventDefault()
    setActive(next)
    grid.current?.querySelector<HTMLElement>(`[data-day="${next.day}"][data-hour="${next.hour}"]`)?.focus()
  }

  return (
    <>
      <div className="analytik-heatmap-scroll">
        <div ref={grid} className="analytik-heatmap" role="grid" aria-label={t('Visitors by weekday and hour')}>
          <div role="row" className="analytik-heatmap-row">
            <span role="columnheader" className="analytik-heatmap-corner">
              <span className="analytik-sr-only">{t('Weekday')}</span>
            </span>
            {HOURS.map((hour) => (
              <span key={hour} role="columnheader" className="analytik-heatmap-hour">
                {hour % 3 === 0 ? hour : <span className="analytik-sr-only">{hour}</span>}
              </span>
            ))}
          </div>
          {result.cells.map((row, day) => (
            <div key={day} role="row" className="analytik-heatmap-row">
              <span role="rowheader" className="analytik-heatmap-day" title={long[day]}>
                {short[day]}
              </span>
              {HOURS.map((hour) => {
                const value = row[hour] ?? 0
                const isPeak = peak > 0 && value === peak
                return (
                  <span
                    key={hour}
                    role="gridcell"
                    className="analytik-heatmap-cell"
                    data-day={day}
                    data-hour={hour}
                    data-peak={isPeak || undefined}
                    tabIndex={active.day === day && active.hour === hour ? 0 : -1}
                    style={{ '--share': peak > 0 ? value / peak : 0 } as CSSProperties}
                    aria-label={t('{weekday} {hour}, {count} visitors', {
                      weekday: long[day] ?? '',
                      hour: hourLabel(hour),
                      count: formatNumber(value),
                    })}
                    onFocus={() => setActive({ day, hour })}
                    onKeyDown={(event) => move(event, day, hour)}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="analytik-muted">
        {busiest
          ? t('Busiest: {weekday} {hour}, {count} visitors. Times are in {zone}.', {
              weekday: long[busiest.day] ?? '',
              hour: hourLabel(busiest.hour),
              count: formatNumber(busiest.value),
              zone: result.tz,
            })
          : t('No visitors in this period.')}
      </p>
    </>
  )
}

/** Visitors per weekday and hour of the day, darker where there are more; the busiest slot is outlined and named. */
export function TrafficHeatmap() {
  const { client, site, query } = useDashboard()
  const result = useResource<HeatmapResult>(requestKey('heatmap', site.id, query), () => client.heatmap(site.id, query))
  return (
    <Card title={t('Busiest hours')} description={t('When visitors arrive, by weekday and hour of the day.')}>
      <Status skeleton="chart" loading={result.loading && !result.data} error={result.error} onRetry={result.reload}>
        {result.data && <Grid result={result.data} />}
      </Status>
    </Card>
  )
}
