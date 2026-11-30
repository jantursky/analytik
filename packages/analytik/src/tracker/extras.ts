/*! analytik extras | MIT | opt-in: file downloads, not-found pages, scroll depth and form submissions, sent through window.analytik */

const DEFAULT_EXTENSIONS = ['pdf', 'zip', 'dmg', 'exe', 'csv', 'xlsx', 'docx', 'pptx', 'mp3', 'mp4']

type Global = ((command: string, ...args: unknown[]) => unknown) & { q?: unknown[][] }

const w = window as Window & { analytik?: Global }
const script = document.currentScript
const attr = script?.getAttribute('data-extensions')
const extensions = new Set(
  (attr ?? DEFAULT_EXTENSIONS.join(' ')).split(/[\s,]+/).map((ext) => ext.replace(/^\./, '').toLowerCase()),
)

// Loaded before the core: queue the calls on the stub the core replays when it starts (see tracker.ts).
if (!w.analytik) {
  const queue: unknown[][] = []
  const stub = ((...args: unknown[]) => void queue.push(args)) as Global
  stub.q = queue
  w.analytik = stub
}

const track = (name: string, props?: Record<string, string>): void => {
  w.analytik?.('track', name, props)
}

// Capture phase, like the core: a link's own handlers cannot stop the event before it is seen.
function onClick(event: Event): void {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!link) return
  let url: URL
  try {
    url = new URL(link.getAttribute('href') ?? '', location.href)
  } catch {
    return
  }
  const dot = url.pathname.lastIndexOf('.')
  if (dot < 0 || !extensions.has(url.pathname.slice(dot + 1).toLowerCase())) return
  track('download', { file: url.pathname })
}

function notFound(): void {
  if (!document.querySelector('meta[name="analytik-404"],body[data-analytik-404]')) return
  let from: string | undefined
  try {
    const ref = new URL(document.referrer)
    from = ref.origin + ref.pathname
  } catch {
    // No referrer, or an unparseable one.
  }
  track('404', from ? { from } : undefined)
}

// Deepest of 25, 50, 75 and 100 percent of the page reached by scrolling, sent once when the page is hidden or left.
function trackScroll(): void {
  let depth = 0
  let sent = false
  addEventListener(
    'scroll',
    () => {
      const percent = ((scrollY + innerHeight) / Math.max(document.documentElement.scrollHeight, 1)) * 100
      depth = Math.max(depth, [100, 75, 50, 25].find((step) => percent >= step) ?? 0)
    },
    { passive: true },
  )
  const send = (): void => {
    if (sent || !depth || document.visibilityState === 'visible') return
    sent = true
    track('scroll', { depth: String(depth) })
  }
  document.addEventListener('visibilitychange', send)
  addEventListener('pagehide', () => {
    if (!sent && depth) {
      sent = true
      track('scroll', { depth: String(depth) })
    }
  })
}

// Form submissions: only forms the site marks with data-analytik-form="name"; no field is read.
function onSubmit(event: Event): void {
  const name = event.target instanceof Element ? event.target.closest('form')?.getAttribute('data-analytik-form') : null
  if (name) track('form', { form: name.slice(0, 64) })
}

if (script?.hasAttribute('data-scroll')) trackScroll()
if (script?.hasAttribute('data-forms')) document.addEventListener('submit', onSubmit, true)
document.addEventListener('click', onClick, true)
document.addEventListener('auxclick', onClick, true)
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', notFound, { once: true })
else notFound()

export {}
