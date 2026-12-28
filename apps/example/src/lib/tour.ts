import { DEMO_LOCKED_TOKEN } from '../config'

/** One feature of the dashboard the demo invites visitors to try: where to go, what to do and what they will see. */
export interface TourPrompt {
  id: string
  feature: string
  /** The full-page address that opens the view, without the host. */
  href: string
  /** What to click and what to expect. */
  text: string
}

export const TOUR: readonly TourPrompt[] = [
  {
    id: 'segments',
    feature: 'Segments',
    href: '/?section=overview#full',
    text: 'Open the segment menu in the toolbar and apply "Visitors from the US". Every view narrows to those visitors; remove the filter chip to widen it again.',
  },
  {
    id: 'filters',
    feature: 'Exclude filters',
    href: '/?section=overview&f.channel=!Direct#full',
    text: 'This address keeps every visit except Direct ones: `!` in front of a value excludes it, `|` lists several (`DE|AT`) and `*docs*` matches anywhere. Remove the chip to see all traffic.',
  },
  {
    id: 'goals',
    feature: 'Goals and funnels',
    href: '/?section=funnels#full',
    text: 'Read the funnels: each step shows how many visitors got through and where they dropped. Events lists the goals with their counts.',
  },
  {
    id: 'retention',
    feature: 'Retention',
    href: '/?section=retention#full',
    text: 'Read the cohort table: each row is the visitors first seen in one week, each cell the share that came back later.',
  },
  {
    id: 'journeys',
    feature: 'Journeys',
    href: '/?section=journeys#full',
    text: 'Follow the paths from the first page; the grey bars are where sessions end. Ctrl or ⌘ plus scroll zooms; on a touch screen use the zoom buttons.',
  },
  {
    id: 'vitals',
    feature: 'Web vitals',
    href: '/?section=pages#full',
    text: 'Find the Core Web Vitals card on Pages: LCP, INP and CLS at the 75th percentile, each rated good, needs work or poor.',
  },
  {
    id: 'domain',
    feature: 'Domains',
    href: '/?section=pages#full',
    text: 'On the Pages card, open the Domain tab to see traffic by hostname: a site with subdomains or several domains tells them apart here, and a click filters by one.',
  },
  {
    id: 'hooks',
    feature: 'React hooks',
    href: '/?section=events#full',
    text: 'The shop example records `plans_seen` with `useTrackVisible` the first time its price cards scroll into view, and `trial_click` with `TrackClick`. Open the shop under Examples and scroll to the plans: the goal is counted once per page load, however often the cards scroll in and out.',
  },
  {
    id: 'annotations',
    feature: 'Annotations',
    href: '/?section=overview#full',
    text: 'Hover or tap a flag on the chart to read its note. Add note opens the form; saving it explains what a note does, because the demo is read-only.',
  },
  {
    id: 'erase',
    feature: 'Visitor erase',
    href: '/?section=sessions#full',
    text: 'Open a session and use Download their data and Erase visitor data under its timeline. Erase would delete that person and clear them from payments; the demo only explains it.',
  },
  {
    id: 'targets',
    feature: 'Goal targets',
    href: '/?section=overview#full',
    text: 'Find the Goals block: the bars show how far signup and checkout are toward their monthly and weekly targets, and the pace they are on.',
  },
  {
    id: 'properties',
    feature: 'Event properties',
    href: '/?section=events&f.goal=signup#full',
    text: 'With the signup goal filtered, the Properties card lists the values of its plan property. Click one to narrow every view to it.',
  },
  {
    id: 'bots',
    feature: 'Bot traffic',
    href: '/?section=bots#full',
    text: 'See which crawlers and AI assistants asked for pages, kept apart from the visitor numbers, with the pages they read most.',
  },
  {
    id: 'import',
    feature: 'Imported history',
    href: '/?section=settings&tab=data#full',
    text: 'The oldest weeks here are marked as imported from Umami. Under Data you see what an import added and can read how to bring your own in.',
  },
  {
    id: 'changelog',
    feature: 'Changelog',
    href: '/?section=settings&tab=changelog#full',
    text: 'Read what changed in each release of the dashboard you are looking at, without leaving it.',
  },
  {
    id: 'keys',
    feature: 'API keys and webhooks',
    href: '/?section=settings&tab=api#full',
    text: 'See a read key and an outgoing Slack webhook (under Payments and API). Creating or removing one explains what it would do.',
  },
  {
    id: 'busiest',
    feature: 'Busiest hours',
    href: '/?section=overview#full',
    text: 'Scroll to Busiest hours: one square for each hour of each weekday, darker where more visitors arrived, with the busiest one named under the grid.',
  },
  {
    id: 'zoom',
    feature: 'Chart zoom',
    href: '/?section=overview#full',
    text: 'Drag across the chart to zoom into those days; on a touch screen press and hold, then drag. With a keyboard, Shift and the arrow keys select and Enter zooms. Reset zoom in the toolbar brings the range back.',
  },
  {
    id: 'pause',
    feature: 'Live pause',
    href: '/?section=realtime#full',
    text: 'Pause updates freezes the live view while you read it, and the same button starts it again.',
  },
  {
    id: 'engagement',
    feature: 'Time on page and scroll depth',
    href: '/?section=pages#full',
    text: 'Each page row also says how long visitors stayed on it and how far down they scrolled.',
  },
  {
    id: 'versions',
    feature: 'Browser and OS versions',
    href: '/?section=overview#full',
    text: 'In the Devices card at the foot of Technology, open the Browser version or OS version tab; a click filters every view by that version.',
  },
  {
    id: 'channels',
    feature: 'Channel rules',
    href: '/?section=settings&tab=privacy#full',
    text: 'Under Channel rules, visits from github.com count as Organic Social instead of Referral, for past visits too.',
  },
  {
    id: 'alerts',
    feature: 'Alerts',
    href: '/?section=settings&tab=alerts#full',
    text: 'Read the rule that sends a message when a day brings far fewer visitors than usual.',
  },
  {
    id: 'keywords',
    feature: 'Search keywords',
    href: '/?section=sources#full',
    text: 'Under Search keywords are the Google searches that showed the site, with clicks, impressions and position.',
  },
  {
    id: 'rating',
    feature: 'Domain Rating',
    href: '/?section=settings&tab=general#full',
    text: 'See the site’s Domain Rating from Ahrefs and how it changed. The number here is made up, as the domain is.',
  },
  {
    id: 'totals',
    feature: 'All sites with totals',
    href: '/?section=sites#full',
    text: 'All sites puts every website side by side and adds them up; this demo has two.',
  },
  {
    id: 'pagegoals',
    feature: 'Page goals',
    href: '/?section=settings&tab=goals#full',
    text: 'A visit to a page can count as a goal with no code on the site: here reaching /pricing is the goal Saw pricing, listed under Events.',
  },
  {
    id: 'editor',
    feature: 'Filter editor',
    href: '/?section=overview#full',
    text: 'Press Add filter, pick what to filter by and whether it must or must not match, then choose from the values in your traffic.',
  },
  {
    id: 'locked',
    feature: 'Locked share links',
    href: `/?section=overview&site=demo&share=${DEMO_LOCKED_TOKEN}#full`,
    text: 'Open a share link that shows only visitors from the United States: the filter is named and cannot be removed.',
  },
]
