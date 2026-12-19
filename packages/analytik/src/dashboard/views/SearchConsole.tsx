import { requestKey, useDashboard } from '../context'
import { useResource } from '../data'
import { formatDecimal, formatNumber } from '../format'
import { t } from '../i18n'
import { Actions, Card, ConfirmButton, Status, useOutcome } from '../ui'
import { Select } from '../ui/select'

/** Whether the server offers the report at all. A shared dashboard never asks. */
export function useSearchConsole(): boolean {
  const { client, readOnly } = useDashboard()
  const me = useResource('me', () => (readOnly ? Promise.resolve(null) : client.me()))
  return me.data?.searchConsole === true
}

/** Linking the site to a Search Console property, and unlinking it. */
export function SearchConsoleSettings() {
  const { client, site } = useDashboard()
  const status = useResource(requestKey('search-console', site.id), () => client.searchConsole(site.id))
  const [outcome, run] = useOutcome()
  const connect = (): void =>
    run(
      client.connectSearchConsole(site.id, window.location.href).then(({ url }) => window.location.assign(url)),
      t('Opening Google…'),
    )
  const data = status.data
  return (
    <Card
      title={t('Search Console')}
      description={t(
        'Shows the Google searches that led to your pages, under Acquisition. The server asks Google only for this report and keeps the access token encrypted.',
      )}
    >
      <Status loading={status.loading && !data} error={status.error} onRetry={status.reload}>
        {data && (
          <div className="analytik-form">
            {data.linked && (
              <>
                {data.properties.length === 0 ? (
                  <p className="analytik-empty">{t('This Google account has no verified property.')}</p>
                ) : (
                  <Select
                    label={t('Property')}
                    value={data.property}
                    options={[
                      ...(data.property ? [] : [{ value: '', label: t('Choose a property') }]),
                      ...data.properties.map((value) => ({ value, label: value })),
                    ]}
                    onChange={(property) =>
                      run(client.setSearchProperty(site.id, property).then(status.reload), t('Settings saved'))
                    }
                  />
                )}
              </>
            )}
            <Actions outcome={outcome}>
              {data.linked ? (
                <ConfirmButton
                  label={t('Disconnect')}
                  title={t('Disconnect Search Console?')}
                  description={t(
                    'The stored access token is deleted. To withdraw the permission itself, remove the app in your Google account.',
                  )}
                  onConfirm={() => run(client.unlinkSearchConsole(site.id).then(status.reload), t('Disconnected'))}
                />
              ) : (
                <button type="button" className="analytik-button" data-variant="primary" onClick={connect}>
                  {t('Connect Google')}
                </button>
              )}
            </Actions>
          </div>
        )}
      </Status>
    </Card>
  )
}

/** The page without its origin, which every row of one property shares; the link still goes to the whole address. */
const pagePath = (url: string): string => url.replace(/^https?:\/\/[^/]+/, '') || '/'

function Keywords() {
  const { client, site, query } = useDashboard()
  const report = useResource(requestKey('search-report', site.id, query.from, query.to), () =>
    client.searchReport(site.id, query),
  )
  const data = report.data
  // A site with no property linked has nothing to show here; Settings is where it is connected.
  if (data && !data.property) return null
  return (
    <Card
      title={t('Search keywords')}
      description={t('From Google Search Console, which is two or three days behind. Dashboard filters do not apply.')}
    >
      <Status skeleton="table" loading={report.loading && !data} error={report.error} onRetry={report.reload}>
        {data &&
          (data.rows.length === 0 ? (
            <p className="analytik-empty">{t('No searches in this period')}</p>
          ) : (
            <div className="analytik-table-wrap">
              <table className="analytik-table analytik-keywords">
                <thead>
                  <tr>
                    <th scope="col">{t('Query')}</th>
                    <th scope="col">{t('Page')}</th>
                    <th scope="col" className="analytik-num">
                      {t('Clicks')}
                    </th>
                    <th scope="col" className="analytik-num">
                      {t('Impressions')}
                    </th>
                    <th scope="col" className="analytik-num">
                      {t('Position')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={`${row.query}\n${row.page}`}>
                      <td>{row.query}</td>
                      <td className="analytik-mono">
                        {/* A link also lets the keyboard reach, and so scroll, a table wider than the screen. */}
                        {/^https?:\/\//.test(row.page) ? (
                          <a className="analytik-link" href={row.page} target="_blank" rel="noopener noreferrer">
                            {pagePath(row.page)}
                          </a>
                        ) : (
                          row.page
                        )}
                      </td>
                      <td className="analytik-num">{formatNumber(row.clicks)}</td>
                      <td className="analytik-num">{formatNumber(row.impressions)}</td>
                      <td className="analytik-num">{formatDecimal(row.position)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </Status>
    </Card>
  )
}

/** The keyword report, only where the server offers it. */
export function SearchKeywords() {
  return useSearchConsole() ? <Keywords /> : null
}
