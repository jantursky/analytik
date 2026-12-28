import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { type ComponentType, lazy, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react'

import { parseSegments } from '../shared/segments'
import type { Comparison, Filters, ShareView, Site } from '../shared/types'
import { type AddressState, readAddress as parseAddress, writeAddress } from './address'
import { createApiClient, type Fetcher } from './api'
import { Brand, BrandContext, type DashboardBrand } from './brand'
import { DashboardProvider, requestKey } from './context'
import { Credits } from './credits'
import { canRefresh, useResource } from './data'
import { dateKey, formatTime } from './format'
import { loadMessages, type Messages, msg, resolveLanguage, setLanguage, t } from './i18n'
import { Icon } from './icons'
import { LanguageSwitch } from './language-switch'
import { NavScroll, useScrollEdges } from './nav-scroll'
import { AddSiteDialog, CreateSiteForm, LoginForm } from './Login'
import { savedCompare, savedRange } from './choices'
import {
  type ChartStyle,
  ChartStyleContext,
  parseChartStyle,
  parseStartView,
  parseTheme,
  parseViews,
  PreferencesProvider,
  usePreferencesStore,
} from './preferences'
import { AddFilter } from './filter-editor'
import { describeFilters } from './filters'
import { customRange, type DateRange, intervalFor, presetRange, recutRange, shiftRange } from './range'
import { sameFilters } from './segments'
import { useShortcuts } from './shortcuts'
import { NEXT_THEME, ThemeToggle } from './theme-toggle'
import { ComparePicker, FilterBar, IntervalPicker, RangePicker } from './Toolbar'
import { ConfirmButton, FaviconsContext, type FaviconSource, LastUpdated, SiteTile, Status } from './ui'
import { LayerContext } from './ui/layer'
import { rangeLabel } from './ui/date-picker'
import { Select } from './ui/select'
import { Switch } from './ui/switch'
import { Tooltip } from './ui/tooltip'
import { UpdateNotice } from './update-notice'
import { Bots } from './views/Bots'
import { Events } from './views/Events'
import { Funnels } from './views/Funnels'
import { Pages, Sources } from './views/Lists'
import { Overview } from './views/Overview'
import { Realtime } from './views/Realtime'
import { Revenue } from './views/Revenue'
import { Sessions } from './views/Sessions'
import { Settings, SETTINGS_SECTIONS, type SettingsSection } from './views/Settings'
import { SitesOverview } from './views/Sites'

// The palette and the shortcuts help load the first time they are opened.
const ImportDialog = lazy(() => import('./views/ImportDialog').then((m) => ({ default: m.ImportDialog })))
const Palette = lazy(() => import('./palette').then((m) => ({ default: m.Palette })))
const ShortcutHelp = lazy(() => import('./palette').then((m) => ({ default: m.ShortcutHelp })))
// The journey chart is the heaviest view and loads only when it is opened.
const LazyJourneys = lazy(() => import('./views/Journeys').then((m) => ({ default: m.Journeys })))
const LazyRetention = lazy(() => import('./views/Retention').then((m) => ({ default: m.Retention })))

function JourneysView() {
  return (
    <Suspense fallback={<div className="analytik-chart-skeleton" />}>
      <LazyJourneys />
    </Suspense>
  )
}

function RetentionView() {
  return (
    <Suspense fallback={<div className="analytik-chart-skeleton" />}>
      <LazyRetention />
    </Suspense>
  )
}

export type DashboardView =
  | 'sites'
  | 'overview'
  | 'sources'
  | 'pages'
  | 'events'
  | 'bots'
  | 'funnels'
  | 'journeys'
  | 'retention'
  | 'revenue'
  | 'sessions'
  | 'realtime'
  | 'settings'

type SiteView = Exclude<DashboardView, 'sites'>

const VIEWS: Record<SiteView, { label: string; component: ComponentType; ranged: boolean }> = {
  overview: { label: msg('Overview'), component: Overview, ranged: true },
  sources: { label: msg('Acquisition'), component: Sources, ranged: true },
  pages: { label: msg('Pages'), component: Pages, ranged: true },
  events: { label: msg('Events'), component: Events, ranged: true },
  bots: { label: msg('Bots'), component: Bots, ranged: true },
  funnels: { label: msg('Funnels'), component: Funnels, ranged: true },
  journeys: { label: msg('Journeys'), component: JourneysView, ranged: true },
  retention: { label: msg('Retention'), component: RetentionView, ranged: true },
  revenue: { label: msg('Revenue'), component: Revenue, ranged: true },
  sessions: { label: msg('Sessions'), component: Sessions, ranged: true },
  realtime: { label: msg('Live'), component: Realtime, ranged: false },
  settings: { label: msg('Settings'), component: Settings, ranged: false },
}

const NAV: { value: DashboardView; label: string }[] = [
  { value: 'sites', label: msg('All sites') },
  ...(Object.keys(VIEWS) as SiteView[]).map((value) => ({ value, label: VIEWS[value].label })),
]

/**
 * The navigation of an admin: the sites overview, the chosen views in order, the current view when it is hidden (so a
 * linked address still shows where it is) and Settings.
 */
function navFor(chosen: readonly DashboardView[] | undefined, current: DashboardView): typeof NAV {
  if (!chosen) return NAV
  const item = (value: DashboardView) => NAV.find((entry) => entry.value === value)
  const shown = [...chosen]
  if (current !== 'sites' && current !== 'settings' && !shown.includes(current)) shown.push(current)
  return [item('sites'), ...shown.map(item), item('settings')].filter((entry) => entry !== undefined)
}

/** What a slot or an extra view is told about the dashboard. */
export interface DashboardSlotContext {
  /** The open site; `undefined` while signing in or before the first site exists. */
  site: Site | undefined
  /** The open view: a built-in name such as `pages`, or `x:<id>` for an extra view. */
  view: string
}

/** A view of your own, shown in the navigation and the command palette after the built-in ones. */
export interface DashboardExtraView {
  /** Letters, digits, `-` and `_`. The navigation and the palette know it as `x:<id>`. */
  id: string
  label: string
  /** The content. The dashboard's period and filters are passed in, so it can follow them. */
  render: (context: { site: Site; from: number; to: number; filters: Filters }) => ReactNode
}

export interface DashboardProps {
  /** Base URL of the analytik API, e.g. `/api`. */
  api: string
  /** Site shown first, and followed when you change it later. Default: the first site. */
  siteId?: string
  /** Called when a person opens another site inside the dashboard, not when you change `siteId`. */
  onSiteChange?: (siteId: string) => void
  /** Replaces `fetch`, e.g. to add headers. Requests use `credentials: 'include'`. */
  fetcher?: Fetcher
  /**
   * Forces a theme. Without it the dashboard follows the Appearance setting, which by default follows a
   * `data-theme` on the page or else `prefers-color-scheme`.
   */
  theme?: 'light' | 'dark'
  /**
   * Forces how charts are drawn: `default`, `dither` (ordered-dither patterns) or `ascii` (text glyphs). Without it the
   * dashboard follows the Style setting under Appearance.
   */
  chartStyle?: ChartStyle
  /** View shown first, and followed when you change it later. Default `overview`. */
  view?: DashboardView
  /** Called when a person opens another view inside the dashboard, not when you change `view`. */
  onViewChange?: (view: DashboardView) => void
  /**
   * Site icons. Default `true`: each site's icon, fetched by the analytik server from the site (its `<link rel="icon">`, else `/favicon.ico`), so the browser never contacts the site. A dark-theme icon the site offers
   * is shown on a dark theme. `false` shows the site's initial; a function returns the icon URL for a site and theme, or `undefined` for the initial.
   */
  favicons?: FaviconSource
  /**
   * Default `true`: the overview layout, live refresh and chart choices are saved in the database and follow the
   * admin to every browser. `false` keeps them in this browser only, e.g. for a shared read-only demo.
   */
  syncPreferences?: boolean
  /**
   * Keeps the open site and view in the address as `?site=<id>&section=pages`, so a refresh, a bookmark or a shared
   * link opens the same place, and Back steps through the views. Default false: an embedded dashboard leaves the
   * host page's address alone.
   */
  urlState?: boolean
  /**
   * Keyboard shortcuts and the ⌘K / Ctrl+K command palette. Default `true`. They act only while focus is inside the
   * dashboard (or on the page, when `urlState` says the dashboard owns it), never while typing in a field or when a
   * dialog is open. Pass `false` when the host page needs the keys.
   */
  shortcuts?: boolean
  /**
   * The language, `'en'` or `'sk'`. Without it the dashboard follows the Language setting, which by default follows the
   * browser's language, else English.
   */
  locale?: string
  /** Replaces single strings, or adds a language: `{ sk: { Overview: 'Prehľad' }, en: { Overview: 'Home' } }`. */
  messages?: Record<string, Messages>
  /**
   * A share token: the dashboard opens read-only for the site named by `siteId` (or `?site=` in the address), through
   * a link made in Settings → Sharing. Without it, a `?share=` in the address does the same.
   */
  share?: string
  /** Content between the navigation and the view, also in a shared dashboard. */
  header?: (context: DashboardSlotContext) => ReactNode
  /** Content under the view, above the credits. */
  footer?: (context: DashboardSlotContext) => ReactNode
  /** Views of your own after the built-in ones. Not offered in a shared dashboard, which shows only what its link allows. */
  extraViews?: readonly DashboardExtraView[]
  /** Your own name and logo in place of the analytik mark: in the header, on the sign-in page and while loading. */
  brand?: DashboardBrand
  /** The line under the dashboard saying it is analytik, with links to its source and its author. Default true. */
  credits?: boolean
}

/** The views a share link can show, in navigation order; Settings, Revenue and the sites overview are admin-only. */
const SHARED_VIEWS: readonly DashboardView[] = [
  'overview',
  'sources',
  'pages',
  'events',
  'bots',
  'funnels',
  'sessions',
  'realtime',
]
/** The API route behind each shared view, which a link may be limited to. */
const SHARE_OF: Partial<Record<DashboardView, ShareView>> = {
  overview: 'overview',
  sources: 'sources',
  pages: 'pages',
  events: 'events',
  bots: 'bots',
  funnels: 'funnels',
  sessions: 'sessions',
  realtime: 'realtime',
}

const NEW_SITE = '\u0000new'
const IMPORT_DATA = '\u0000import'
// A live refresh reads the whole range again; once a minute keeps that affordable on metered databases.
const LIVE_MS = 60_000
const YEAR_MS = 365 * 24 * 3_600_000

/** The time now; read by name so event handlers may call it. */
const clock = (): number => Date.now()

/** The same preset ending now, keeping the chosen interval; custom ranges stay as they are. */
const renew = (range: DateRange, timeZone?: string): DateRange =>
  range.preset === 'custom' ? range : { ...presetRange(range.preset, Date.now(), timeZone), interval: range.interval }

const VOCABULARY = {
  views: ['sites', ...Object.keys(VIEWS)],
  tabs: SETTINGS_SECTIONS as readonly string[],
}

/** The state the current address names; anything unknown is left out. */
const readAddress = (search = location.search, timeZone?: string): AddressState =>
  parseAddress(search, VOCABULARY, Date.now(), timeZone)

// A burst of changes is announced once, after it settles.
const ANNOUNCE_MS = 600

/**
 * The text to announce once `state` has changed and stayed so for a moment. Nothing is said while `ready` is false (the
 * first load, whose result becomes the starting point) or when the state comes back to what was last announced.
 */
function useAnnouncement(ready: boolean, state: unknown[], text: () => string): string {
  const [message, setMessage] = useState('')
  const key = JSON.stringify(state)
  const last = useRef<string>(undefined)
  useEffect(() => {
    if (!ready) return
    if (last.current === undefined) {
      last.current = key
      return
    }
    if (last.current === key) return
    const timer = setTimeout(() => {
      last.current = key
      setMessage(text())
    }, ANNOUNCE_MS)
    return () => clearTimeout(timer)
    // `text` is read when the timer fires; the key already says when it would differ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key])
  return message
}

/** The full dashboard: login, sites overview, site switcher, date range, filters and every view. */
export function Dashboard({
  api,
  siteId,
  fetcher,
  theme,
  chartStyle,
  view: initialViewProp,
  onSiteChange,
  onViewChange,
  favicons = true,
  syncPreferences = true,
  brand,
  credits = true,
  header: headerSlot,
  footer: footerSlot,
  extraViews,
  urlState = false,
  shortcuts = true,
  locale,
  messages,
  share,
}: DashboardProps) {
  const initialView = initialViewProp ?? 'overview'
  const [unauthorized, setUnauthorized] = useState(false)
  // A share token makes the dashboard read-only: from the prop, else the address (also when urlState is off).
  const [shareToken] = useState(
    () =>
      share ??
      (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('share')) ??
      undefined,
  )
  const readOnly = shareToken !== undefined
  const [initial] = useState(() => (urlState || readOnly ? readAddress() : undefined))
  const [chosenId, setChosenId] = useState(() => initial?.site ?? siteId)
  const [requestedView, setViewState] = useState<DashboardView>(
    () => (initial?.view as DashboardView | undefined) ?? initialView,
  )
  // Whether the view was named (by the prop, the address or a click); until then the saved start page applies.
  const [viewPicked, setViewPicked] = useState(() => initialViewProp !== undefined || !!initial?.view)
  const [tab, setTab] = useState<SettingsSection | undefined>(initial?.tab as SettingsSection | undefined)
  const [customizing, setCustomizing] = useState(false)
  // The extra view that is open, if any; the built-in `view` stays as it was behind it.
  const [extraId, setExtraId] = useState<string>()
  const [range, setRange] = useState(() => initial?.range ?? presetRange('7d', Date.now()))
  // The zone whose days the range covers: the open site's once it is known, the browser's until then.
  const [zone, setZone] = useState<string>()
  // The range an address named, read again in the site's zone, as its dates are the site's days.
  const [linkedRange, setLinkedRange] = useState(() =>
    initial?.range ? { search: location.search, range: initial.range } : undefined,
  )
  const [filters, setFilters] = useState<Filters>(() => initial?.filters ?? {})
  // What the host passed last: a change of it is followed, a value that stays leaves the person's choice alone.
  const [hosted, setHosted] = useState({ siteId, view: initialViewProp })
  if (siteId !== hosted.siteId || initialViewProp !== hosted.view) {
    setHosted({ siteId, view: initialViewProp })
    if (siteId !== undefined && siteId !== hosted.siteId && siteId !== chosenId) {
      setChosenId(siteId)
      setFilters({})
    }
    if (initialViewProp !== undefined && initialViewProp !== hosted.view) {
      setViewPicked(true)
      setViewState(initialViewProp)
      setExtraId(undefined)
      setTab(undefined)
    }
  }
  const [compare, setCompare] = useState<Comparison | undefined>(initial?.compare)
  // A segment named in the address, applied once the saved segments are known (they may still be loading).
  const [pendingSegment, setPendingSegment] = useState(initial?.segment)
  const [adding, setAdding] = useState(false)
  const [addingFilter, setAddingFilter] = useState(false)
  const [importing, setImporting] = useState(false)
  // Bumped by "Refresh" on a custom range, which has no newer data window to move to; remounts the view.
  const [generation, setGeneration] = useState(0)
  // Popups portal into the root so they inherit its theme variables.
  const [root, setRoot] = useState<HTMLDivElement | null>(null)

  const client = useMemo(() => {
    const base = fetcher ?? ((input: string, init?: RequestInit) => fetch(input, init))
    return createApiClient(api, async (input, init) => {
      // A share link's token travels in the address, which is also what a CDN keeps the response under.
      const url = shareToken
        ? `${input}${input.includes('?') ? '&' : '?'}share=${encodeURIComponent(shareToken)}`
        : input
      const response = await base(url, init)
      if (response.status === 401 && !input.endsWith('/auth/login') && !shareToken) setUnauthorized(true)
      return response
    })
  }, [api, fetcher, shareToken])
  const apiUrl = useMemo(() => new URL(api, location.href).href.replace(/\/+$/, ''), [api])
  const loaded = useResource<{ sites: Site[]; views: ShareView[]; filter?: Filters }>(
    requestKey('sites', api, unauthorized, shareToken, chosenId),
    () => {
      if (unauthorized) return Promise.resolve({ sites: [], views: [] })
      if (!readOnly) return client.sites().then((all) => ({ sites: all, views: [] }))
      if (!chosenId) return Promise.reject(new Error('A share link needs the site in the address'))
      return client
        .sharedSite(chosenId)
        .then((shared) => ({ sites: [shared.site], views: shared.views, filter: shared.filter }))
    },
  )
  const sites = { ...loaded, data: loaded.data?.sites }
  // What the share link is locked to; bot counts belong to no visit, so such a link does not offer them.
  const locked = readOnly ? loaded.data?.filter : undefined
  // The views a share link shows; undefined for the admin, who sees all of them.
  const allowed = readOnly
    ? SHARED_VIEWS.filter(
        (v) =>
          !(locked && v === 'bots') &&
          (!loaded.data?.views.length || loaded.data.views.includes(SHARE_OF[v] ?? 'overview')),
      )
    : undefined
  // Saved in the database once signed in, so every browser shows the same layout and keeps live refresh on. A shared
  // dashboard has no admin to save for, so its choices stay in the visitor's browser.
  const preferences = usePreferencesStore(syncPreferences && !readOnly ? client : undefined, !unauthorized)
  const live = preferences.values.live === true
  // The views the admin chose to show; a shared dashboard has no such choice and keeps its own list.
  const chosenViews = readOnly ? undefined : parseViews(preferences.values.views)
  const startView = chosenViews && !viewPicked ? parseStartView(preferences.values.startView, chosenViews) : undefined
  const wanted = startView ?? requestedView
  // A shared dashboard has no admin whose choice it could follow.
  const style = chartStyle ?? (readOnly ? 'default' : parseChartStyle(preferences.values.chartStyle))
  const view = allowed && !allowed.includes(wanted) ? (allowed[0] ?? 'overview') : wanted
  // The period and comparison from the last visit, unless the address names its own or the admin already chose here.
  // Applied while rendering, like the linked segment below; the saved copy from the database may arrive later.
  const [choicesSettled, setChoicesSettled] = useState(() => !!(initial?.range ?? initial?.compare))
  const [mountedAt] = useState(() => Date.now())
  const savedPeriod = savedRange(preferences.values, mountedAt, zone)
  const savedComparison = savedCompare(preferences.values)
  const applySaved = !choicesSettled && (savedPeriod !== undefined || savedComparison !== undefined)
  if (applySaved) {
    setChoicesSettled(true)
    if (savedPeriod) setRange(savedPeriod)
    if (savedComparison) setCompare(savedComparison)
  }
  // Presets are remembered for next time; a custom range is not.
  const chooseRange = (next: DateRange): void => {
    setChoicesSettled(true)
    setRange(next)
    if (next.preset !== 'custom') preferences.update({ period: next.preset, interval: next.interval })
  }
  const chooseCompare = (next: Comparison | undefined): void => {
    setChoicesSettled(true)
    setCompare(next)
    preferences.update({ compare: next })
  }
  // What a zoomed chart goes back to. It counts only while the range is still the one the zoom set.
  const [zoomed, setZoomed] = useState<{ range: DateRange; before: DateRange; compare?: Comparison }>()
  const isZoomed = zoomed?.range === range
  const zoom = (start: number, end: number | undefined): void => {
    // A bucket such as a week may begin before the range does.
    const from = Math.max(start, range.from)
    const to = Math.min(end ?? range.to, range.to)
    // Buckets of a day or more are cut in the site's timezone: the range takes their dates, not their instants.
    const days = range.interval === 'hour' ? null : customRange(dateKey(from, zone), dateKey(to - 1, zone), zone)
    const next: DateRange = days ?? { preset: 'custom', from, to, interval: intervalFor(from, to) }
    setZoomed({ range: next, before: isZoomed ? zoomed.before : range, compare: isZoomed ? zoomed.compare : compare })
    setChoicesSettled(true)
    setRange(next)
    // A year earlier would overlap a range longer than a year.
    if (compare === 'year' && next.to - next.from > YEAR_MS) setCompare(undefined)
  }
  const resetZoom = (): void => {
    if (!zoomed) return
    setRange(renew(zoomed.before, zone))
    setCompare(zoomed.compare)
    setZoomed(undefined)
  }
  const segments = parseSegments(preferences.values.segments)
  // Set while rendering, as React allows for a component's own state, rather than in an effect that renders twice.
  const linked = pendingSegment ? segments.find((s) => s.id === pendingSegment) : undefined
  if (linked) {
    setFilters(linked.filters)
    setPendingSegment(undefined)
  }
  const changeFilters = (next: Filters): void => {
    setPendingSegment(undefined)
    setFilters(next)
  }

  // The language comes from the prop, the saved choice or the browser. A catalog is fetched once per language; until
  // it arrives the dashboard reads in English. Like the format settings, it is set before the children render.
  const language = resolveLanguage(
    locale,
    preferences.values.language,
    typeof navigator === 'undefined' ? [] : navigator.languages,
  )
  const [catalog, setCatalog] = useState<{ language: string; messages: Messages }>({ language: 'en', messages: {} })
  useEffect(() => {
    let current = true
    void loadMessages(language).then((loaded) => {
      if (current) setCatalog({ language, messages: loaded })
    })
    return () => {
      current = false
    }
  }, [language])
  setLanguage(catalog.language, catalog.messages, messages?.[catalog.language])
  const setLive = (on: boolean): void => preferences.update({ live: on })

  // Switching views swaps the content for a short loading state. When the toolbar is stuck, the new view starts at
  // its top instead of wherever the scroll position ends up.
  const main = useRef<HTMLDivElement>(null)
  // On a phone the toolbar scrolls sideways; the side that hides more controls fades out.
  const { ref: toolbarRef, edges: toolbarEdges } = useScrollEdges<HTMLDivElement>()
  const setView = (next: DashboardView): void => {
    if (allowed && !allowed.includes(next)) return
    setExtraId(undefined)
    if (next !== 'settings') setTab(undefined)
    const element = main.current
    const toolbar = element?.querySelector('.analytik-toolbar')
    if (element && toolbar && next !== view) {
      const stuckAt = toolbar.getBoundingClientRect().top
      if (element.getBoundingClientRect().top < stuckAt) {
        element.style.scrollMarginTop = `${stuckAt}px`
        element.scrollIntoView({ block: 'start' })
      }
    }
    setViewPicked(true)
    setViewState(next)
  }

  // A shadow under the toolbar once the view's content has scrolled beneath it.
  useEffect(() => {
    const update = (): void => {
      const toolbar = main.current?.querySelector('.analytik-toolbar')
      const content = main.current?.querySelector('.analytik-view')
      if (!toolbar || !content) return
      const under = content.getBoundingClientRect().top < toolbar.getBoundingClientRect().bottom - 1
      toolbar.toggleAttribute('data-stuck', under)
    }
    update()
    document.addEventListener('scroll', update, { capture: true, passive: true })
    window.addEventListener('resize', update)
    return () => {
      document.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
    }
  })

  // The header's height, so the sticky toolbar sits right under it.
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = header.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() =>
      root?.style.setProperty('--analytik-header-height', `${element.offsetHeight}px`),
    )
    observer.observe(element)
    return () => observer.disconnect()
  })

  const liveOn = live && range.preset !== 'custom'
  const [refreshedAt, setRefreshedAt] = useState(clock)
  // Hidden or offline, nothing is asked; a connection that comes back is refreshed at once.
  useEffect(() => {
    if (!liveOn) return
    const tick = (): void => {
      if (!canRefresh()) return
      setRange((shown) => renew(shown, zone))
      setRefreshedAt(clock())
    }
    const timer = setInterval(tick, LIVE_MS)
    addEventListener('online', tick)
    return () => {
      clearInterval(timer)
      removeEventListener('online', tick)
    }
  }, [liveOn, zone])

  const list = sites.data ?? []
  const site = list.find((s) => s.id === chosenId) ?? list[0]
  // A preset is cut again in the site's zone and custom dates keep their days. Set while rendering, like the choices
  // above, and not in the same pass, which would start from the range they replace.
  if (!applySaved && site && site.timezone !== zone) {
    setZone(site.timezone)
    const linked =
      range.preset === 'custom' && range === linkedRange?.range
        ? readAddress(linkedRange.search, site.timezone).range
        : undefined
    setRange(linked ?? recutRange(range, zone, site.timezone))
  }
  // The host is told about a person's changes: ones that did not come with a new value of its own props, and, for
  // the view, not the saved start page that applies by itself.
  const told = useRef<{ site: string; view: DashboardView; hosted: typeof hosted }>(undefined)
  useEffect(() => {
    if (!site) return
    const last = told.current
    told.current = { site: site.id, view, hosted }
    if (!last) return
    if (site.id !== last.site && hosted.siteId === last.hosted.siteId) onSiteChange?.(site.id)
    if (view !== last.view && viewPicked && hosted.view === last.hosted.view) onViewChange?.(view)
  })
  const builtIn = allowed ? NAV.filter((item) => allowed.includes(item.value)) : navFor(chosenViews, view)
  const extras = allowed ? [] : (extraViews ?? [])
  const extra = extras.find((entry) => entry.id === extraId)
  const nav: { value: string; label: string }[] = [
    ...builtIn,
    ...extras.map((entry) => ({ value: `x:${entry.id}`, label: entry.label })),
  ]
  const active = extra ? `x:${extra.id}` : view
  const go = (value: string): void => {
    if (value.startsWith('x:')) {
      if (!extras.some((entry) => `x:${entry.id}` === value)) return
      // An extra view needs a site, so the sites overview gives way to the overview behind it.
      if (view === 'sites') setViewState('overview')
      setViewPicked(true)
      setExtraId(value.slice(2))
    } else setView(value as DashboardView)
  }

  // The address follows the whole state. Moving to another site or view adds a history entry, so Back steps through
  // places; anything else (Settings section, range, interval, filters) replaces it, so Back skips the clicks.
  const written = useRef<{ site: string; view: string } | null>(null)
  const siteKey = site?.id
  const nextUrl =
    urlState && siteKey
      ? writeAddress(
          new URL(location.href),
          {
            site: siteKey,
            view,
            tab,
            range,
            compare,
            filters,
            // A segment stands for its filters; until the saved segments have loaded the one in the address is kept.
            segment:
              segments.find((s) => Object.keys(filters).length > 0 && sameFilters(s.filters, filters))?.id ??
              (Object.keys(filters).length === 0 ? pendingSegment : undefined),
          },
          zone,
        )
      : null
  const nextHref = nextUrl?.href
  useEffect(() => {
    if (!nextUrl || !siteKey) return
    const place = { site: siteKey, view }
    const moved = written.current && (written.current.site !== place.site || written.current.view !== place.view)
    if (nextUrl.href !== location.href) history[moved ? 'pushState' : 'replaceState'](null, '', nextUrl)
    written.current = place
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nextHref stands for nextUrl, which is rebuilt every render
  }, [nextHref, siteKey, view])
  useEffect(() => {
    if (!urlState) return
    const back = (): void => {
      const next = readAddress()
      setChosenId(next.site)
      setViewPicked(true)
      setViewState((next.view as DashboardView | undefined) ?? 'overview')
      setTab(next.tab as SettingsSection | undefined)
      setRange(next.range ?? presetRange('7d', Date.now()))
      setLinkedRange(next.range && { search: location.search, range: next.range })
      setZone(undefined)
      setCompare(next.compare)
      setPendingSegment(next.segment)
      setFilters(next.filters)
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [urlState])
  const current = view === 'sites' ? undefined : VIEWS[view]

  // One polite message after the view, range, comparison or filters change; the first load and refreshes say nothing.
  const announced = useAnnouncement(
    !!site,
    [view, range.preset === 'custom' ? `${range.from}-${range.to}` : range.preset, compare, filters],
    () =>
      t('Updated {view}: {range}{count, plural, =0 {} one {, # filter} other {, # filters}}', {
        view: t(extra?.label ?? current?.label ?? 'All sites'),
        range: rangeLabel(range, zone),
        count: Object.keys(filters).length,
      }),
  )

  const addFilter = (dimension: string, value: string): void => {
    setPendingSegment(undefined)
    setFilters((f) => ({ ...f, [dimension]: value }))
    if (!extra && !current?.ranged) setView('overview')
  }
  const openSite = (id: string): void => {
    setChosenId(id)
    changeFilters({})
  }
  const refresh = (): void => {
    client.clearCache()
    setRefreshedAt(clock())
    if (range.preset === 'custom') setGeneration((g) => g + 1)
    else setRange(renew(range, zone))
  }
  const singleKeys = preferences.values.singleKeys !== false
  const [overlay, setOverlay] = useState<'palette' | 'help' | null>(null)
  // The values each breakdown block has loaded, so the palette can offer them as filters without asking again.
  const [known] = useState(() => new Map<string, string[]>())
  const pending = useShortcuts(
    root,
    {
      go: (next) => {
        if (nav.some((item) => item.value === next)) go(next)
      },
      step: (direction) => {
        const next =
          extra || (view !== 'sites' && VIEWS[view].ranged) ? shiftRange(range, direction, clock(), zone) : null
        if (next) setRange(next)
      },
      refresh,
      help: () => setOverlay('help'),
      palette: () => setOverlay('palette'),
    },
    { enabled: shortcuts && !unauthorized && sites.data !== undefined, global: urlState, singleKeys },
  )
  const created = (next: Site): void => {
    setAdding(false)
    setChosenId(next.id)
    // A site just added opens on its tracking code, the next thing to do with it.
    setTab('tracking')
    setView('settings')
    sites.reload()
  }

  let content
  if (unauthorized) {
    content = <LoginForm client={client} onLogin={() => setUnauthorized(false)} />
  } else if (readOnly && sites.error) {
    content = (
      <div className="analytik-empty" role="alert">
        <p>{t('This share link does not work. It may have been revoked or expired.')}</p>
      </div>
    )
  } else if (sites.loading || sites.error) {
    content = (
      <>
        {brand && sites.loading && (
          <p className="analytik-brand analytik-brand-loading">
            <Brand />
          </p>
        )}
        <Status loading={sites.loading} error={sites.error} onRetry={sites.reload} />
      </>
    )
  } else if (!site) {
    content = <CreateSiteForm client={client} onCreated={created} />
  } else if (!current) {
    content = (
      <SitesOverview
        client={client}
        sites={list}
        onOpen={(s, day) => {
          openSite(s.id)
          // The day is that site's, so the range is cut in its zone straight away.
          const picked = day ? customRange(day, day, s.timezone) : null
          if (picked) {
            setZone(s.timezone)
            chooseRange(picked)
          }
          setView('overview')
        }}
        onLive={(s) => {
          openSite(s.id)
          setView('realtime')
        }}
        onSettings={(s) => {
          openSite(s.id)
          setView('settings')
        }}
        onAdd={() => setAdding(true)}
        onImport={() => setImporting(true)}
        onChange={sites.reload}
      />
    )
  } else {
    const View = current.component
    content = (
      <DashboardProvider
        client={client}
        apiUrl={apiUrl}
        site={site}
        range={range}
        filters={filters}
        compare={compare}
        known={known}
        onFilter={addFilter}
        onZoom={zoom}
        onSiteChange={sites.reload}
        onViewChange={(next, section) => {
          setView(next)
          if (section) setTab(section)
        }}
        customizing={customizing && view === 'overview' && !readOnly}
        readOnly={readOnly}
      >
        <div
          className="analytik-toolbar"
          ref={toolbarRef}
          data-edge-start={toolbarEdges.left || undefined}
          data-edge-end={toolbarEdges.right || undefined}
        >
          <div className="analytik-action-left">
            <h1 className="analytik-sr-only">{t(extra?.label ?? current.label)}</h1>
            {readOnly ? (
              <span className="analytik-pill analytik-switcher analytik-site-name">
                <SiteTile site={site} />
                {site.name}
              </span>
            ) : (
              <Select
                label={t('Site')}
                hideLabel
                className="analytik-pill analytik-switcher"
                leading={<SiteTile site={site} />}
                value={site.id}
                options={[
                  ...[...list]
                    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
                    .map((s) => ({
                      value: s.id,
                      label: s.name,
                      description: s.domain,
                      icon: <SiteTile site={s} />,
                    })),
                  {
                    value: NEW_SITE,
                    label: t('Add website…'),
                    icon: (
                      <span className="analytik-tile analytik-tile-add" aria-hidden="true">
                        +
                      </span>
                    ),
                  },
                  {
                    value: IMPORT_DATA,
                    label: t('Import from another tool'),
                    icon: (
                      <span className="analytik-tile analytik-tile-add" aria-hidden="true">
                        <Icon name="upload" />
                      </span>
                    ),
                  },
                ]}
                onChange={(id) => {
                  if (id === NEW_SITE) setAdding(true)
                  else if (id === IMPORT_DATA) setImporting(true)
                  else openSite(id)
                }}
              />
            )}
            {(extra !== undefined || current.ranged) && (
              <>
                <RangePicker range={range} onChange={chooseRange} timeZone={zone} />
                <IntervalPicker range={range} onChange={chooseRange} />
                {isZoomed && (
                  <button type="button" className="analytik-pill" onClick={resetZoom}>
                    <Icon name="reset" />
                    {t('Reset zoom')}
                  </button>
                )}
                <AddFilter
                  filters={filters}
                  onApply={changeFilters}
                  open={addingFilter}
                  onOpenChange={setAddingFilter}
                />
                <ComparePicker compare={compare} onChange={chooseCompare} />
                <div className="analytik-live-group">
                  <Switch
                    className="analytik-pill analytik-live-toggle"
                    checked={liveOn}
                    disabled={range.preset === 'custom'}
                    onChange={setLive}
                  >
                    <span className="analytik-live-dot" data-idle={liveOn ? undefined : ''} aria-hidden="true" />
                    {t('Live')}
                  </Switch>
                  <Tooltip
                    label={
                      liveOn
                        ? `${t('Refresh')} · ${t('Last updated {time}', { time: formatTime(refreshedAt) })}`
                        : t('Refresh')
                    }
                  >
                    <button
                      type="button"
                      className="analytik-pill-icon analytik-pill"
                      aria-label={t('Refresh')}
                      onClick={refresh}
                    >
                      <Icon name="refresh" />
                    </button>
                  </Tooltip>
                </div>
                {liveOn && <LastUpdated at={refreshedAt} quiet />}
              </>
            )}
          </div>
          <div className="analytik-action-right">
            {view === 'overview' && customizing && !readOnly && (
              <ConfirmButton
                label={t('Reset')}
                icon="reset"
                tone="plain"
                title={t('Reset the overview?')}
                description={t(
                  'The overview goes back to the six default blocks, and the summary to its default numbers and chart. This changes it for every admin.',
                )}
                confirmLabel={t('Reset layout')}
                onConfirm={() => preferences.update({ layout: undefined, summary: undefined })}
              />
            )}
            {view === 'overview' && !readOnly && (
              <button
                type="button"
                className="analytik-button analytik-customize"
                data-variant={customizing ? 'primary' : undefined}
                aria-pressed={customizing}
                onClick={() => setCustomizing(!customizing)}
              >
                <Icon name={customizing ? 'check' : 'layout'} />
                {customizing ? t('Done') : t('Customize')}
              </button>
            )}
          </div>
        </div>
        {(extra !== undefined || current.ranged) && <FilterBar filters={filters} onChange={changeFilters} />}
        <AnimatePresence mode="wait">
          {extra ? (
            <div className="analytik-view" key={`x:${extra.id}-${site.id}-${generation}`}>
              {extra.render({ site, from: range.from, to: range.to, filters })}
            </div>
          ) : view === 'settings' ? (
            <Settings key={`${view}-${site.id}-${generation}`} section={tab} onSectionChange={setTab} />
          ) : (
            <View key={`${view}-${site.id}-${generation}`} />
          )}
        </AnimatePresence>
      </DashboardProvider>
    )
  }

  return (
    <BrandContext value={brand}>
      <MotionConfig reducedMotion="user">
        <div
          className="analytik"
          data-theme={theme ?? parseTheme(preferences.values.theme)}
          data-chart-style={style === 'default' ? undefined : style}
          ref={setRoot}
        >
          <PreferencesProvider value={preferences}>
            <ChartStyleContext value={style}>
              <LayerContext value={root}>
                <FaviconsContext
                  value={
                    readOnly
                      ? () => undefined
                      : favicons === true
                        ? (s, theme) =>
                            s.id &&
                            `${apiUrl}/sites/${s.id}/favicon?${[theme === 'dark' ? 'theme=dark' : '', s.iconHash ? `v=${s.iconHash}` : ''].filter(Boolean).join('&')}`
                        : favicons
                  }
                >
                  {!unauthorized && site && !readOnly && <UpdateNotice client={client} />}
                  {!unauthorized && site && (
                    <header className="analytik-header" ref={header}>
                      <div className="analytik-header-left">
                        <span className="analytik-brand">
                          <Brand />
                        </span>
                        <NavScroll label={t('Dashboard')} active={active}>
                          <ul>
                            {nav.map(({ value, label }) => (
                              <li key={value}>
                                <button
                                  type="button"
                                  className="analytik-nav-item"
                                  aria-current={value === active ? 'page' : undefined}
                                  onClick={() => go(value)}
                                >
                                  {value === active && (
                                    <motion.span
                                      className="analytik-nav-pill"
                                      layoutId="analytik-nav-pill"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>{t(label)}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        </NavScroll>
                      </div>
                      <div className="analytik-header-right">
                        {locale === undefined && <LanguageSwitch />}
                        <ThemeToggle />
                        {!readOnly && (
                          <button
                            type="button"
                            className="analytik-button analytik-signout"
                            onClick={() => void client.logout().finally(() => setUnauthorized(true))}
                          >
                            {t('Log out')}
                          </button>
                        )}
                      </div>
                    </header>
                  )}
                  {!unauthorized && headerSlot?.({ site, view: active })}
                  {/* Not a <main>: the dashboard is embedded in pages that have their own. */}
                  <div
                    className="analytik-main"
                    ref={main}
                    data-centered={unauthorized || (!sites.loading && !sites.error && !site) ? '' : undefined}
                  >
                    {locked && (
                      <p className="analytik-locked" role="note">
                        {t('Limited to: {filter}', { filter: describeFilters(locked) })}
                      </p>
                    )}
                    {content}
                  </div>
                  <div className="analytik-sr-only" role="status" aria-live="polite">
                    {announced}
                  </div>
                  {!unauthorized && footerSlot?.({ site, view: active })}
                  {credits && <Credits />}
                  {pending && (
                    <div className="analytik-chord-hint" role="status">
                      <kbd>{pending}</kbd> {t('then a letter to go to a view')}
                    </div>
                  )}
                  <Suspense fallback={null}>
                    {overlay === 'palette' && site && (
                      <Palette
                        onClose={() => setOverlay(null)}
                        controls={{
                          views: nav,
                          go,
                          sites: list,
                          siteId: site.id,
                          openSite,
                          setRange: chooseRange,
                          timeZone: zone,
                          singleKeys,
                          showShortcuts: () => setOverlay('help'),
                          openFilterEditor: () => setAddingFilter(true),
                          live,
                          setLive,
                          cycleTheme: () => {
                            const theme = parseTheme(preferences.values.theme) ?? 'system'
                            const next = NEXT_THEME[theme]
                            preferences.update({ theme: next === 'system' ? undefined : next })
                          },
                          refresh,
                          compare,
                          setCompare: chooseCompare,
                          segments,
                          applySegment: (segment) => changeFilters({ ...segment.filters }),
                          filters,
                          clearFilters: () => changeFilters({}),
                          addFilter,
                          known,
                        }}
                      />
                    )}
                    {overlay === 'help' && (
                      <ShortcutHelp views={nav} singleKeys={singleKeys} onClose={() => setOverlay(null)} />
                    )}
                  </Suspense>
                  {!unauthorized && !readOnly && importing && (
                    <Suspense>
                      <ImportDialog
                        client={client}
                        sites={list}
                        open
                        onClose={() => setImporting(false)}
                        onImported={sites.reload}
                        onOpen={(next) => {
                          openSite(next.id)
                          setView('overview')
                        }}
                      />
                    </Suspense>
                  )}
                  {!unauthorized && !readOnly && (
                    <AddSiteDialog
                      client={client}
                      sites={list}
                      open={adding}
                      onCreated={created}
                      onClose={() => setAdding(false)}
                    />
                  )}
                </FaviconsContext>
              </LayerContext>
            </ChartStyleContext>
          </PreferencesProvider>
        </div>
      </MotionConfig>
    </BrandContext>
  )
}
