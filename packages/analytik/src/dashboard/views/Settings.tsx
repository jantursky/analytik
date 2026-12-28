import { AnimatePresence, motion } from 'motion/react'
import { type ComponentType, type SubmitEvent, useEffect, useRef, useState } from 'react'

import type {
  ChannelRule,
  GoalTarget,
  PathRule,
  PaymentProvider,
  PrivacyMode,
  Site,
  TargetPeriod,
  PageGoal,
} from '../../shared/types'
import { parseDate } from '../../shared/time'
import { cleanDomain, domainProblem } from '../../shared/url'
import type { ExportFormat } from '../api'
import { useDashboard } from '../context'
import { useResource } from '../data'
import { countryName } from '../format'
import { msg, t } from '../i18n'
import { Icon, type IconName } from '../icons'
import { DomainField } from '../Login'
import { Logo } from '../logo'
import { NavScroll } from '../nav-scroll'
import { buildCampaignUrl, buildSnippet, type CampaignParams } from '../snippet'
import { Actions, Card, ConfirmButton, CopyButton, Field, Notice, useOutcome } from '../ui'
import { CurrencySelect } from '../ui/currency'
import { DatePicker } from '../ui/date-picker'
import { stagger, View } from '../ui/motion'
import { Select, type SelectOption } from '../ui/select'
import { Switch } from '../ui/switch'
import { TimeZoneSelect } from '../ui/timezone'
import { Tooltip } from '../ui/tooltip'
import { AlertSettings } from './AlertSettings'
import { Changelog } from './Changelog'
import { DebugSettings } from './DebugSettings'
import { DefaultsSettings } from './DefaultsSettings'
import { SearchConsoleSettings, useSearchConsole } from './SearchConsole'
import { ApiKeysSettings } from './ApiKeysSettings'
import { EmailSettings } from './EmailSettings'
import { FormatSettings, ThemeSettings } from './FormatSettings'
import { ImportedData } from './ImportData'
import { IntegrationPrompt } from './IntegrationPrompt'
import { MODE_INFO } from './privacy-modes'
import { SharingSettings } from './SharingSettings'
import { WebhookSettings } from './WebhookSettings'
import { SiteLifecycle } from './SiteActions'
import { DomainRating } from './DomainRating'
import { SiteSync } from './SiteSync'

type SiteDraft = Omit<Site, 'id' | 'createdAt'>

/** A form over some of the site's fields; saving sends only those fields. `prepare` fixes up the patch and says whether to save. */
function useSiteForm<K extends keyof SiteDraft>(
  fields: readonly K[],
  prepare?: (patch: Pick<SiteDraft, K>) => boolean,
) {
  const { client, site, onSiteChange } = useDashboard()
  const [draft, setDraft] = useState<Site>(site)
  const [outcome, run] = useOutcome()
  const set = <F extends K>(key: F, value: Site[F]): void => setDraft({ ...draft, [key]: value })
  const submit = (event: SubmitEvent): void => {
    event.preventDefault()
    const patch = {} as Pick<SiteDraft, K>
    for (const key of fields) patch[key] = draft[key]
    if (prepare && !prepare(patch)) return
    run(client.updateSite(site.id, patch).then(onSiteChange), t('Settings saved'))
  }
  return { draft, set, submit, outcome }
}

const SaveButton = () => (
  <button type="submit" className="analytik-button" data-variant="primary">
    {t('Save')}
  </button>
)

/** Name, domain, time zone and currency. */
export function SiteSettings() {
  const [touched, setTouched] = useState(false)
  const { draft, set, submit, outcome } = useSiteForm(['name', 'domain', 'timezone', 'currency'], (patch) => {
    setTouched(true)
    const domain = domainProblem(patch.domain) ? null : cleanDomain(patch.domain)
    if (!domain) return false
    patch.domain = domain
    return true
  })
  return (
    <Card
      title={t('Site')}
      description={t('How the site is named, where its events come from and how its reports are dated.')}
    >
      <form className="analytik-form" onSubmit={submit}>
        <div className="analytik-row">
          <Field label={t('Name')}>
            <input
              className="analytik-input"
              value={draft.name}
              onChange={(e) => set('name', e.target.value)}
              required
            />
          </Field>
          <DomainField
            value={draft.domain}
            onChange={(domain) => set('domain', domain)}
            hint={t('Events are accepted from this domain and its subdomains only.')}
            touched={touched}
            onBlur={() => setTouched(true)}
          />
        </div>
        <div className="analytik-row">
          <TimeZoneSelect
            label={t('Timezone')}
            hint={t('Days and hours in reports start in this zone.')}
            value={draft.timezone}
            onChange={(timezone) => set('timezone', timezone)}
          />
          <CurrencySelect
            label={t('Currency')}
            hint={t('Revenue is reported in this currency.')}
            value={draft.currency}
            onChange={(currency) => set('currency', currency)}
          />
        </div>
        <Actions outcome={outcome}>
          <SaveButton />
        </Actions>
      </form>
    </Card>
  )
}

const MAX_TARGETS = 20

const PERIOD_OPTIONS: SelectOption<TargetPeriod>[] = [
  { value: 'week', label: msg('Week') },
  { value: 'month', label: msg('Month') },
  { value: 'quarter', label: msg('Quarter') },
]

const MAX_PAGE_GOALS = 20

/** Goals counted from page views, such as reaching a thank-you page, without tracking code. */
export function PageGoalSettings() {
  const { draft, set, submit, outcome } = useSiteForm(['pageGoals'], (patch) => {
    patch.pageGoals = patch.pageGoals.filter((row) => row.name.trim() || row.path.trim())
    return true
  })
  const rows = draft.pageGoals
  const update = (index: number, change: Partial<PageGoal>): void =>
    set(
      'pageGoals',
      rows.map((row, i) => (i === index ? { ...row, ...change } : row)),
    )
  return (
    <Card
      title={t('Page goals')}
      description={t(
        'A view of a matching page counts as the goal, past visits included, and removing the rule takes it back. A trailing * matches a prefix.',
      )}
    >
      <form className="analytik-form" onSubmit={submit}>
        {rows.length === 0 && <p className="analytik-empty">{t('No page goals yet')}</p>}
        <div className="analytik-target-rows">
          {rows.map((row, index) => (
            <fieldset key={index} className="analytik-target-row">
              <legend className="analytik-sr-only">{t('Page goal {number}', { number: index + 1 })}</legend>
              <Field label={t('Goal name')}>
                <input
                  className="analytik-input"
                  value={row.name}
                  maxLength={100}
                  placeholder="signup"
                  onChange={(e) => update(index, { name: e.target.value })}
                />
              </Field>
              <Field label={t('Page path')}>
                <input
                  className="analytik-input"
                  value={row.path}
                  maxLength={500}
                  placeholder="/thank-you"
                  onChange={(e) => update(index, { path: e.target.value })}
                />
              </Field>
              <button
                type="button"
                className="analytik-button"
                aria-label={t('Remove page goal {number}', { number: index + 1 })}
                onClick={() =>
                  set(
                    'pageGoals',
                    rows.filter((_, i) => i !== index),
                  )
                }
              >
                {t('Remove')}
              </button>
            </fieldset>
          ))}
        </div>
        <Actions outcome={outcome}>
          <button
            type="button"
            className="analytik-button"
            disabled={rows.length >= MAX_PAGE_GOALS}
            onClick={() => set('pageGoals', [...rows, { name: '', path: '' }])}
          >
            {t('Add a page goal')}
          </button>
          <SaveButton />
        </Actions>
      </form>
    </Card>
  )
}

/** Targets for goals: a number to reach within a week, month or quarter, shown as progress in the Goals block. */
export function GoalSettings() {
  const { draft, set, submit, outcome } = useSiteForm(['targets'], (patch) => {
    // A row without a goal name is a row left empty, not a mistake worth refusing the save for.
    patch.targets = patch.targets.filter((row) => row.goal.trim())
    return true
  })
  const rows = draft.targets
  const update = (index: number, change: Partial<GoalTarget>): void =>
    set(
      'targets',
      rows.map((row, i) => (i === index ? { ...row, ...change } : row)),
    )
  return (
    <Card
      title={t('Goal targets')}
      description={t(
        'A number a goal should reach in a week, month or quarter. The Goals block on the overview shows the progress.',
      )}
    >
      <form className="analytik-form" onSubmit={submit}>
        {rows.length === 0 && <p className="analytik-empty">{t('No targets yet')}</p>}
        <div className="analytik-target-rows">
          {rows.map((row, index) => (
            <fieldset key={index} className="analytik-target-row">
              <legend className="analytik-sr-only">{t('Target {number}', { number: index + 1 })}</legend>
              <Field label={t('Goal name')}>
                <input
                  className="analytik-input"
                  value={row.goal}
                  maxLength={100}
                  placeholder="signup"
                  onChange={(e) => update(index, { goal: e.target.value })}
                />
              </Field>
              <Field label={t('Target')}>
                <input
                  className="analytik-input"
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={row.target || ''}
                  placeholder="1000"
                  onChange={(e) => update(index, { target: Math.trunc(Number(e.target.value)) })}
                />
              </Field>
              <Select
                label={t('Period')}
                value={row.period}
                options={PERIOD_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))}
                onChange={(period) => update(index, { period })}
              />
              <button
                type="button"
                className="analytik-button"
                aria-label={t('Remove target {number}', { number: index + 1 })}
                onClick={() =>
                  set(
                    'targets',
                    rows.filter((_, i) => i !== index),
                  )
                }
              >
                {t('Remove')}
              </button>
            </fieldset>
          ))}
        </div>
        <p className="analytik-field-hint">{t("Periods start in the site's time zone, and weeks on Monday.")}</p>
        <Actions outcome={outcome}>
          <button
            type="button"
            className="analytik-button"
            disabled={rows.length >= MAX_TARGETS}
            onClick={() => set('targets', [...rows, { goal: '', target: 0, period: 'month' }])}
          >
            {t('Add a target')}
          </button>
          <SaveButton />
        </Actions>
      </form>
    </Card>
  )
}

const DEFAULT_VITALS_SAMPLE = 10

/** Whether the tracker measures Core Web Vitals, and for what share of page views. */
export function VitalsSettings() {
  const { site } = useDashboard()
  const [on, setOn] = useState(site.vitalsSample > 0)
  const [sample, setSample] = useState(String(site.vitalsSample || DEFAULT_VITALS_SAMPLE))
  const { submit, outcome } = useSiteForm(['vitalsSample'], (patch) => {
    patch.vitalsSample = on ? Math.min(100, Math.max(1, Math.round(Number(sample)) || DEFAULT_VITALS_SAMPLE)) : 0
    return true
  })
  return (
    <Card
      title={t('Core Web Vitals')}
      description={t(
        'Loading, responsiveness and layout shift from real visits, for a share of page views. The numbers travel with the update sent when a visitor leaves a page.',
      )}
    >
      <form className="analytik-form" onSubmit={submit}>
        <div className="analytik-switches">
          <Switch checked={on} onChange={setOn}>
            {t('Measure Core Web Vitals')}
          </Switch>
        </div>
        {on && (
          <Field
            label={t('Share of page views measured (%)')}
            hint={t(
              'Each measured page view adds one row to your database, so a smaller share costs fewer writes. Paste the updated tracking snippet into your pages.',
            )}
          >
            <input
              className="analytik-input"
              type="number"
              min={1}
              max={100}
              step={1}
              inputMode="numeric"
              value={sample}
              onChange={(e) => setSample(e.target.value)}
            />
          </Field>
        )}
        <Actions outcome={outcome}>
          <SaveButton />
        </Actions>
      </form>
    </Card>
  )
}

/** Privacy mode, retention, ignored addresses and localhost. */
export function PrivacySettings() {
  const { client, site } = useDashboard()
  const [ignoredIps, setIgnoredIps] = useState(site.ignoredIps.join('\n'))
  const [countries, setCountries] = useState(site.blockedCountries.join(', '))
  const countryCodes = countries
    .split(/[\s,]+/)
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean)
  const [pathRules, setPathRules] = useState(
    site.pathRules
      .map((rule) => (rule.type === 'rewrite' ? `rewrite ${rule.pattern} ${rule.to}` : `exclude ${rule.pattern}`))
      .join('\n'),
  )
  const [channelRules, setChannelRules] = useState(
    site.channelRules.map((rule) => `${rule.type} ${rule.value} ${rule.channel}`).join('\n'),
  )
  const [ipProblem, setIpProblem] = useState(false)
  const addMyIp = (): void => {
    setIpProblem(false)
    client.myIp().then(
      ({ ip }) => {
        if (!ip) {
          setIpProblem(true)
          return
        }
        setIgnoredIps((list) =>
          list.split(/[\s,]+/).includes(ip) ? list : `${list.trimEnd()}${list.trim() ? '\n' : ''}${ip}`,
        )
      },
      () => setIpProblem(true),
    )
  }
  const ignoreLink = `https://${site.domain}/?analytik_ignore=true`
  const undoLink = `https://${site.domain}/?analytik_ignore=false`
  const { draft, set, submit, outcome } = useSiteForm(
    [
      'privacyMode',
      'retentionDays',
      'ignoredIps',
      'blockedCountries',
      'ignoreAdmins',
      'allowLocalhost',
      'pathRules',
      'channelRules',
    ],
    (patch) => {
      // One rule per line: `exclude /admin/**` or `rewrite /user/:id /user/[id]`; a line that is neither reaches the server as is.
      patch.pathRules = pathRules
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [type, pattern, to] = line.split(/\s+/)
          return (type === 'exclude' ? { type, pattern } : { type, pattern, to }) as PathRule
        })
      // One rule per line: `host news.example.com Email` or `tag newsletter Email`; the rest of the line names the channel.
      patch.channelRules = channelRules
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [type, value, ...channel] = line.split(/\s+/)
          return { type, value, channel: channel.join(' ') } as ChannelRule
        })
      patch.ignoredIps = ignoredIps
        .split(/[\s,]+/)
        .map((ip) => ip.trim())
        .filter(Boolean)
      patch.blockedCountries = countryCodes
      return true
    },
  )
  return (
    <Card
      title={t('Privacy and data collection')}
      description={t('What the tracker may store, and which visits are counted.')}
    >
      <form className="analytik-form" onSubmit={submit}>
        <fieldset className="analytik-choices">
          <legend className="analytik-field-label">{t('Privacy mode')}</legend>
          <div className="analytik-choice-grid">
            {MODE_INFO.map((mode) => (
              <label key={mode.value} className="analytik-choice">
                <input
                  type="radio"
                  name="privacyMode"
                  value={mode.value}
                  checked={draft.privacyMode === mode.value}
                  onChange={() => set('privacyMode', mode.value)}
                />
                <span>
                  <span className="analytik-choice-title">
                    <strong>{t(mode.label)}</strong>
                    <Tooltip
                      rich
                      label={
                        <dl className="analytik-mode-facts">
                          {mode.details.map(({ title, text }) => (
                            <div key={title}>
                              <dt>{t(title)}</dt>
                              <dd>{t(text)}</dd>
                            </div>
                          ))}
                        </dl>
                      }
                    >
                      <button
                        type="button"
                        className="analytik-mode-info"
                        aria-label={t('What {mode} mode means', { mode: t(mode.label) })}
                      >
                        <Icon name="info" />
                      </button>
                    </Tooltip>
                  </span>
                  <span className="analytik-mode-banner" data-need={mode.banner}>
                    {t(mode.bannerLabel)}
                  </span>
                  <span className="analytik-field-hint">{t(mode.hint)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="analytik-row">
          <Field label={t('Keep data for (days)')} hint={t('Empty keeps everything.')}>
            <input
              className="analytik-input"
              type="number"
              min={1}
              value={draft.retentionDays ?? ''}
              onChange={(e) => set('retentionDays', e.target.value ? Number(e.target.value) : null)}
            />
          </Field>
          <Field
            label={t('Ignored IP addresses')}
            hint={t(
              'One address or range (203.0.113.0/24) per line. Matching requests are dropped before anything is stored. A shared office address hides its other visitors too.',
            )}
          >
            <textarea
              className="analytik-input"
              rows={3}
              value={ignoredIps}
              onChange={(e) => setIgnoredIps(e.target.value)}
            />
            <span className="analytik-copy">
              <button type="button" className="analytik-button" onClick={addMyIp}>
                {t('Add my current IP')}
              </button>
              <Notice
                outcome={ipProblem ? { ok: false, text: t('The server could not tell your address.') } : undefined}
              />
            </span>
          </Field>
        </div>
        <Field
          label={t('Excluded countries')}
          hint={t(
            'Two-letter codes such as SK, CZ. Visits from these countries are not stored; a visit whose country is unknown is.',
          )}
        >
          <input
            className="analytik-input"
            autoCapitalize="characters"
            spellCheck={false}
            value={countries}
            onChange={(e) => setCountries(e.target.value)}
          />
          {countryCodes.length > 0 && (
            <span className="analytik-field-hint">
              {countryCodes.map((code) => (/^[A-Z]{2}$/.test(code) ? countryName(code) : code)).join(', ')}
            </span>
          )}
        </Field>
        <Field
          label={t('Page path rules')}
          hint={t(
            'One rule per line: exclude /admin/** drops a path, rewrite /user/:id /user/[id] stores another path. * stays within one segment, ** crosses segments. Rules apply to new visits only.',
          )}
        >
          <textarea
            className="analytik-input"
            rows={3}
            spellCheck={false}
            value={pathRules}
            onChange={(e) => setPathRules(e.target.value)}
          />
        </Field>
        <Field
          label={t('Channel rules')}
          hint={t(
            'One rule per line: host news.example.com Email sends visits from a site and its subdomains to a channel, tag newsletter Email does the same for a utm_source or ref value. Rules apply to all visits, past ones included, and removing one restores them.',
          )}
        >
          <textarea
            className="analytik-input"
            rows={3}
            spellCheck={false}
            value={channelRules}
            onChange={(e) => setChannelRules(e.target.value)}
          />
        </Field>
        <Field
          label={t('Ignore this browser')}
          hint={t(
            'Open this link in a browser to stop counting its visits, on any network. It is remembered in that browser only.',
          )}
        >
          <span className="analytik-copy analytik-copy-field">
            <input className="analytik-input" readOnly value={ignoreLink} onFocus={(e) => e.currentTarget.select()} />
            <CopyButton text={ignoreLink} label={t('Copy link')} />
          </span>
          <span className="analytik-field-hint">
            {t('To count that browser again, open')} <code>{undoLink}</code>
          </span>
        </Field>
        <Switch checked={draft.ignoreAdmins} onChange={(on) => set('ignoreAdmins', on)}>
          {t('Ignore signed-in admins (only when this dashboard and the tracker are on one origin)')}
        </Switch>
        <Switch checked={draft.allowLocalhost} onChange={(on) => set('allowLocalhost', on)}>
          {t('Accept events from localhost (for testing; turn off once live)')}
        </Switch>
        <Actions outcome={outcome}>
          <SaveButton />
        </Actions>
      </form>
    </Card>
  )
}

type UpdateChoice = '60' | '240' | '0'

// How often an open page reports that the visitor is still there. Each report is a request, which counts on hosts
// that bill per request.
const UPDATE_CHOICES: { value: UpdateChoice; label: string; description: string }[] = [
  {
    value: '240',
    label: msg('Every 4 minutes'),
    description: msg('Readers stay in the live view; about a quarter of the requests of every minute.'),
  },
  {
    value: '60',
    label: msg('Every minute'),
    description: msg('The most exact time on page if a browser closes without saying so; the most requests.'),
  },
  {
    value: '0',
    label: msg('Only when leaving'),
    description: msg('The fewest requests; readers drop out of the live view after five quiet minutes.'),
  },
]

const modeOptions = () =>
  MODE_INFO.map(({ value, label, hint, bannerLabel }) => ({
    value,
    label: t(label),
    description: `${t(hint)} ${t(bannerLabel)}.`,
  }))

export function SnippetGenerator() {
  const { site, apiUrl } = useDashboard()
  const [mode, setMode] = useState<PrivacyMode>(site.privacyMode)
  const [requireInteraction, setRequireInteraction] = useState(true)
  const [autoOutbound, setAutoOutbound] = useState(true)
  const [keepQuery, setKeepQuery] = useState('')
  const [updates, setUpdates] = useState<UpdateChoice>('240')
  const snippet = buildSnippet({
    site: site.id,
    apiUrl,
    mode,
    requireInteraction,
    autoOutbound,
    keepQuery,
    pingInterval: Number(updates),
    vitals: site.vitalsSample,
    debug: false,
  })

  return (
    <Card title={t('Tracking snippet')} description={t('Paste it into the head of every page.')}>
      <div className="analytik-row">
        <Select label={t('Mode')} value={mode} options={modeOptions()} onChange={setMode} />
        <Field label={t('Keep query parameters')} hint={t('Comma-separated, besides utm_*, ref and source.')}>
          <input className="analytik-input" value={keepQuery} onChange={(e) => setKeepQuery(e.target.value)} />
        </Field>
        <Select
          label={t('Activity updates')}
          value={updates}
          options={UPDATE_CHOICES.map((c) => ({ ...c, label: t(c.label), description: t(c.description) }))}
          onChange={setUpdates}
        />
      </div>
      <div className="analytik-switches">
        <Switch checked={requireInteraction} onChange={setRequireInteraction}>
          {t('Wait for an interaction or 3 seconds on screen before counting (filters bots)')}
        </Switch>
        <Switch checked={autoOutbound} onChange={setAutoOutbound}>
          {t('Track clicks on outbound links')}
        </Switch>
      </div>
      <pre className="analytik-code" aria-label={t('Snippet')}>
        <code>{snippet}</code>
      </pre>
      <Actions>
        <CopyButton text={snippet} label={t('Copy snippet')} />
      </Actions>
    </Card>
  )
}

const CAMPAIGN_FIELDS: { key: keyof CampaignParams; label: string; param: string; meaning: string; example: string }[] =
  [
    {
      key: 'source',
      label: msg('Source (required)'),
      param: 'utm_source',
      meaning: msg('Where the click comes from'),
      example: 'newsletter',
    },
    { key: 'medium', label: msg('Medium'), param: 'utm_medium', meaning: msg('The kind of channel'), example: 'email' },
    {
      key: 'campaign',
      label: msg('Campaign'),
      param: 'utm_campaign',
      meaning: msg('The promotion it belongs to'),
      example: 'spring_sale',
    },
    {
      key: 'term',
      label: msg('Term'),
      param: 'utm_term',
      meaning: msg('A paid keyword, shown as Keyword'),
      example: 'web analytics',
    },
    {
      key: 'content',
      label: msg('Content'),
      param: 'utm_content',
      meaning: msg('Which link or ad variant'),
      example: 'header_button',
    },
  ]

/** The link with its campaign parameters highlighted. */
function CampaignUrl({ url }: { url: string }) {
  return (
    <code className="analytik-url" aria-label={t('Campaign link')}>
      {url.split(/(?=[?&#])/).map((part, index) => (
        <span key={index} className={/^[?&]utm_/.test(part) ? 'analytik-url-param' : undefined}>
          {part}
        </span>
      ))}
    </code>
  )
}

export function CampaignLinkBuilder() {
  const [base, setBase] = useState('')
  const [params, setParams] = useState<Required<CampaignParams>>({
    source: '',
    medium: '',
    campaign: '',
    term: '',
    content: '',
  })
  const url = params.source.trim() ? buildCampaignUrl(base, params) : null

  return (
    <Card
      title={t('Campaign link builder')}
      description={t('Tag the links you share, so visits through them are credited to the right campaign.')}
    >
      <Field label={t('Page URL')}>
        <input
          className="analytik-input"
          type="url"
          value={base}
          placeholder="https://example.com/pricing"
          onChange={(e) => setBase(e.target.value)}
        />
      </Field>
      <div className="analytik-row analytik-row-wrap">
        {CAMPAIGN_FIELDS.map(({ key, label, example }) => (
          <Field key={key} label={t(label)}>
            <input
              className="analytik-input"
              value={params[key]}
              placeholder={example}
              onChange={(e) => setParams({ ...params, [key]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <section className="analytik-preview" aria-label={t('Preview')}>
        <h3 className="analytik-eyebrow">{t('Preview')}</h3>
        {url ? <CampaignUrl url={url} /> : <p className="analytik-muted">{t('Enter a full page URL and a source.')}</p>}
        <dl className="analytik-params">
          {CAMPAIGN_FIELDS.map(({ key, param, meaning }) => (
            <div key={key} data-set={params[key].trim() ? '' : undefined}>
              <dt>
                <code>{param}</code>
              </dt>
              <dd>{params[key].trim() || '—'}</dd>
              <dd className="analytik-field-hint">{t(meaning)}</dd>
            </div>
          ))}
        </dl>
        <p className="analytik-field-hint">
          {t(
            'Visitors who open this link are counted under Sources, in the Source, Medium, Campaign, Keyword and Content tabs.',
          )}
        </p>
      </section>
      {url && (
        <Actions>
          <CopyButton text={url} label={t('Copy link')} />
        </Actions>
      )}
    </Card>
  )
}

function ApiKey() {
  const { client, site } = useDashboard()
  const [before, after] = t('For server-side goals and payments ({code}).', { code: '\u0001' }).split('\u0001')
  const [key, setKey] = useState<string>()
  const [outcome, run] = useOutcome()
  return (
    <Card
      title={t('API key')}
      description={
        <>
          {before}
          <code>Authorization: Bearer …</code>
          {after}
        </>
      }
    >
      {key && (
        <>
          <pre className="analytik-code" aria-label={t('New API key')}>
            <code>{key}</code>
          </pre>
          <p className="analytik-muted">{t('Store it now: it is shown only once.')}</p>
        </>
      )}
      <Actions outcome={outcome}>
        {key && <CopyButton text={key} label={t('Copy key')} />}
        <ConfirmButton
          label={t('Rotate key')}
          title={t('Rotate the API key?')}
          description={t(
            'A new key is created and the current one stops working at once. Servers that still send the old key are refused until you update them.',
          )}
          confirmLabel={t('Rotate key')}
          onConfirm={() =>
            run(
              client.rotateKey(site.id).then((r) => setKey(r.apiKey)),
              t('New key created'),
            )
          }
        />
      </Actions>
    </Card>
  )
}

const PROVIDERS: { value: PaymentProvider; label: string }[] = [
  { value: 'stripe', label: 'Stripe' },
  { value: 'dodo', label: 'Dodo Payments' },
  { value: 'lemonsqueezy', label: 'Lemon Squeezy' },
  { value: 'paddle', label: 'Paddle' },
  { value: 'polar', label: 'Polar' },
  { value: 'razorpay', label: 'Razorpay' },
  { value: 'creem', label: 'Creem' },
  { value: 'gumroad', label: 'Gumroad' },
]

function Webhook({
  provider,
  label,
  onRemoved,
}: {
  provider: PaymentProvider
  label: string
  /** Called once the provider no longer needs a place in the list. */
  onRemoved: () => void
}) {
  const { client, site, apiUrl, onSiteChange } = useDashboard()
  const [secret, setSecret] = useState('')
  const [outcome, run] = useOutcome()
  const url = `${apiUrl}/webhooks/${provider}/${encodeURIComponent(site.id)}`
  const connected = site.webhooks?.[provider] ?? false
  const submit = (event: SubmitEvent): void => {
    event.preventDefault()
    run(
      client.updateSite(site.id, { webhookSecrets: { [provider]: secret } }).then((updated) => {
        setSecret('')
        onSiteChange(updated)
      }),
      t('{provider} secret saved', { provider: label }),
    )
  }
  return (
    <form className="analytik-form analytik-webhook" onSubmit={submit}>
      <div className="analytik-webhook-head">
        <h3>
          <span className="analytik-provider" aria-hidden="true">
            <Logo name={label} />
          </span>
          {label}
        </h3>
        <span className="analytik-badge" data-trend={connected ? 'up' : 'flat'}>
          {connected ? t('Secret saved') : t('Not set up')}
        </span>
      </div>
      <div className="analytik-row">
        <Field label={t('Endpoint URL')}>
          <input className="analytik-input analytik-mono" value={url} readOnly />
        </Field>
        <Field label={t('Signing secret')}>
          <input
            className="analytik-input"
            type="password"
            autoComplete="off"
            value={secret}
            placeholder={connected ? t('Saved; enter a new one to replace it') : undefined}
            onChange={(e) => setSecret(e.target.value)}
            required
          />
        </Field>
      </div>
      <Actions outcome={outcome}>
        <CopyButton text={url} label={t('Copy URL')} />
        {connected ? (
          <ConfirmButton
            label={t('Remove')}
            title={t('Remove {provider}?', { provider: label })}
            description={t('The signing secret is deleted, and payments from it are no longer recorded.')}
            onConfirm={() =>
              run(
                client.updateSite(site.id, { webhookSecrets: { [provider]: null } }).then((updated) => {
                  onSiteChange(updated)
                  onRemoved()
                }),
                t('Provider removed'),
              )
            }
          />
        ) : (
          <button type="button" className="analytik-button" onClick={onRemoved}>
            {t('Remove')}
          </button>
        )}
        <button type="submit" className="analytik-button">
          {t('Save secret')}
        </button>
      </Actions>
    </form>
  )
}

/** The providers with a saved secret, plus any added here; the rest are one choice away. */
function PaymentWebhooks() {
  const { site } = useDashboard()
  const [added, setAdded] = useState<PaymentProvider[]>([])
  const [choice, setChoice] = useState<PaymentProvider | ''>('')
  const shown = PROVIDERS.filter((p) => (site.webhooks?.[p.value] ?? false) || added.includes(p.value))
  const available = PROVIDERS.filter((p) => !shown.includes(p))
  const picked = available.find((p) => p.value === choice) ?? available[0]
  const add = (): void => {
    if (!picked) return
    setAdded((current) => [...current, picked.value])
    setChoice('')
  }
  return (
    <Card
      title={t('Payment webhooks')}
      description={t(
        'Point your payment provider at the endpoint and paste its signing secret. Payments are matched to the visits that led to them.',
      )}
    >
      <AnimatePresence initial={false}>
        {shown.length === 0 && (
          <motion.p
            key="empty"
            className="analytik-muted"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            {t('No payment provider yet. Add the one you use.')}
          </motion.p>
        )}
        {shown.map((p) => (
          <motion.div
            key={p.value}
            className="analytik-webhook-item"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <Webhook
              provider={p.value}
              label={p.label}
              onRemoved={() => setAdded((current) => current.filter((v) => v !== p.value))}
            />
          </motion.div>
        ))}
      </AnimatePresence>
      {picked && (
        <div className="analytik-row analytik-webhook-add">
          <Select
            label={t('Provider')}
            hideLabel
            value={picked.value}
            options={available.map((p) => ({ value: p.value, label: p.label, icon: <Logo name={p.label} /> }))}
            onChange={setChoice}
          />
          <button type="button" className="analytik-button" onClick={add}>
            <Icon name="plus" />
            {t('Add provider')}
          </button>
        </div>
      )}
    </Card>
  )
}

function DataExport() {
  const { client, site } = useDashboard()
  const [outcome, run] = useOutcome()
  const formats: ExportFormat[] = ['json', 'csv']
  return (
    <Card
      title={t('Export and maintenance')}
      description={t('Download everything stored for this site, or re-run attribution.')}
    >
      <Actions outcome={outcome}>
        <button
          type="button"
          className="analytik-button"
          onClick={() => run(client.rematch(site.id), t('Payment attribution re-run'))}
        >
          {t('Re-run payment attribution')}
        </button>
        {formats.map((format) => (
          <a key={format} className="analytik-button" href={client.exportUrl(site.id, format)} download>
            {t('Export {format}', { format: format.toUpperCase() })}
          </a>
        ))}
      </Actions>
    </Card>
  )
}

function DataDeletion() {
  const { client, site } = useDashboard()
  const [before, setBefore] = useState('')
  const [outcome, run] = useOutcome()
  return (
    <Card
      title={t('Delete old data')}
      description={t(
        'Removes the visits recorded before a day. Older payments stay for revenue, without customer details.',
      )}
    >
      <div className="analytik-row">
        <DatePicker label={t('Delete data before')} value={before} onChange={setBefore} />
      </div>
      <Actions outcome={outcome}>
        <ConfirmButton
          label={t('Delete')}
          title={t('Delete everything before {date}?', { date: before })}
          disabled={!before}
          description={t(
            'Events and sessions from before that day are removed for good, and older payments lose their customer details. This cannot be undone.',
          )}
          confirmLabel={t('Delete data')}
          onConfirm={() => run(client.purge(site.id, parseDate(before, site.timezone) ?? 0), t('Data deleted'))}
        />
      </Actions>
    </Card>
  )
}

interface Section {
  value: string
  label: string
  icon: IconName
  content: ComponentType
  /** Set apart from the site's own settings, e.g. the test data tools. */
  tone?: 'debug' | 'meta'
}

const SECTIONS: readonly [Section, ...Section[]] = [
  {
    value: 'general',
    label: msg('General'),
    icon: 'sliders',
    content: () => (
      <>
        <SiteSettings />
        <SiteSync />
        <DomainRating />
        <SiteLifecycle />
      </>
    ),
  },
  { value: 'privacy', label: msg('Privacy'), icon: 'shield', content: PrivacySettings },
  {
    value: 'tracking',
    label: msg('Tracking code'),
    icon: 'code',
    content: () => (
      <>
        <VitalsSettings />
        <SnippetGenerator />
        <IntegrationPrompt />
      </>
    ),
  },
  { value: 'campaigns', label: msg('Campaign links'), icon: 'link', content: CampaignLinkBuilder },
  {
    value: 'goals',
    label: msg('Goals'),
    icon: 'target',
    content: () => (
      <>
        <GoalSettings />
        <PageGoalSettings />
      </>
    ),
  },
  { value: 'alerts', label: msg('Alerts'), icon: 'alert', content: AlertSettings },
  {
    value: 'payments',
    label: msg('Payments and API'),
    icon: 'card',
    content: () => (
      <>
        <PaymentWebhooks />
        <WebhookSettings />
        <ApiKey />
      </>
    ),
  },
  {
    value: 'data',
    label: msg('Data'),
    icon: 'database',
    content: () => (
      <>
        <DataExport />
        <ImportedData />
        <DataDeletion />
      </>
    ),
  },
  { value: 'search', label: msg('Search Console'), icon: 'search', content: SearchConsoleSettings },
  { value: 'sharing', label: msg('Sharing'), icon: 'link', content: SharingSettings },
  { value: 'api', label: msg('API keys'), icon: 'lock', content: ApiKeysSettings },
  { value: 'email', label: msg('Email'), icon: 'mail', content: EmailSettings },
  { value: 'appearance', label: msg('Appearance'), icon: 'theme', content: ThemeSettings },
  { value: 'formatting', label: msg('Formatting'), icon: 'format', content: FormatSettings },
  { value: 'defaults', label: msg('Defaults'), icon: 'sliders', content: DefaultsSettings, tone: 'meta' },
  { value: 'changelog', label: msg('Changelog'), icon: 'clock', content: Changelog },
  { value: 'debug', label: msg('Debug'), icon: 'bug', content: DebugSettings, tone: 'debug' },
]

/** Every Settings section, in order; an address may name any of them. */
export const SETTINGS_SECTIONS = SECTIONS.map((s) => s.value)

export type SettingsSection =
  | 'general'
  | 'privacy'
  | 'tracking'
  | 'campaigns'
  | 'goals'
  | 'alerts'
  | 'payments'
  | 'data'
  | 'search'
  | 'sharing'
  | 'api'
  | 'email'
  | 'appearance'
  | 'formatting'
  | 'defaults'
  | 'changelog'
  | 'debug'

/**
 * Site settings in sections: a list on the left (a scrolling row on phones) and the chosen section's cards. `section`
 * picks the one shown first, e.g. the tracking code right after a site was added.
 */
export function Settings({
  section: chosen,
  onSectionChange,
}: { section?: SettingsSection; onSectionChange?: (section: SettingsSection) => void } = {}) {
  const { client } = useDashboard()
  // The debug tools write made-up data, so the section only shows on a server that opted in with `debug: true`.
  const debug = useResource('debug', () => client.debug().catch(() => ({ enabled: false })))
  const searching = useSearchConsole()
  const sections = SECTIONS.filter(
    (s) => (s.value !== 'debug' || debug.data?.enabled) && (s.value !== 'search' || searching),
  )
  const [own, setOwn] = useState<string>(chosen ?? SECTIONS[0].value)
  const section = onSectionChange ? (chosen ?? SECTIONS[0].value) : own
  const setSection = (value: SettingsSection): void => {
    setOwn(value)
    onSectionChange?.(value)
  }
  const current = sections.find((s) => s.value === section) ?? SECTIONS[0]
  const Content = current.content
  const top = useRef<HTMLDivElement>(null)
  const shown = useRef(section)
  // A new section starts at its top, also when the page was scrolled down inside the previous, longer one.
  useEffect(() => {
    if (shown.current === section) return
    shown.current = section
    const box = top.current
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' })
  }, [section])
  return (
    <View>
      <div className="analytik-settings" ref={top}>
        {/* On a phone the list is one visible control with the current section, instead of a strip to scroll. */}
        <div className="analytik-settings-picker">
          <Select
            label={t('Settings')}
            hideLabel
            className="analytik-pill"
            value={section}
            leading={<Icon name={current.icon} />}
            options={sections.map(({ value, label, icon }) => ({ value, label: t(label), icon: <Icon name={icon} /> }))}
            onChange={(value) => setSection(value as SettingsSection)}
          />
        </div>
        <NavScroll className="analytik-settings-nav" label={t('Settings')} active={section}>
          <ul>
            {sections.map(({ value, label, icon, tone }) => (
              <li key={value} data-tone={tone}>
                <button
                  type="button"
                  className="analytik-nav-item"
                  aria-current={value === section ? 'page' : undefined}
                  onClick={() => setSection(value as SettingsSection)}
                >
                  {value === section && (
                    <motion.span className="analytik-nav-pill" layoutId="analytik-settings-pill" aria-hidden="true" />
                  )}
                  <span className="analytik-settings-label">
                    <Icon name={icon} />
                    {t(label)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </NavScroll>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={section}
            className="analytik-settings-body"
            variants={stagger}
            initial="hidden"
            animate="show"
            exit="exit"
          >
            <Content />
          </motion.div>
        </AnimatePresence>
      </div>
    </View>
  )
}
