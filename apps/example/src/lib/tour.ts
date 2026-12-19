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
    text: 'Follow the paths from the first page; the grey bars are where sessions end. Ctrl or ⌘ plus scroll zooms.',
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
    text: 'Hover a flag on the chart to read its note. Add note opens the form; saving it explains what a note does, because the demo is read-only.',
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
]
