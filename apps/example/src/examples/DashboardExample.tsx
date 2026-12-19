import 'analytik/dashboard/styles.css'
import { useState } from 'react'

import { Dashboard } from 'analytik/dashboard'

import { API_BASE, DEMO_SEGMENTS, SITE_ID } from '../config'
import { STEPS } from '../lib/steps'

// The embeddable dashboard. The demo server signs every request in, so there is no login form,
// and it refuses every write: the data you see is seeded and shared by all visitors. The demo site's
// domain is made up, so its tile shows this app's icon instead of asking that domain for a favicon. Layout and chart
// choices stay in each visitor's browser instead of the shared database.
const icon = () => '/icon.svg'

// Because those choices stay in the browser, the seeded segments have to start there too.
function seedSegments(): void {
  try {
    const saved = JSON.parse(localStorage.getItem('analytik:preferences') ?? '{}') as Record<string, unknown>
    if (saved.segments !== undefined) return
    localStorage.setItem('analytik:preferences', JSON.stringify({ ...saved, segments: DEMO_SEGMENTS }))
  } catch {
    // Private mode or a broken value: the demo just starts without segments.
  }
}
/** `urlState` keeps the view, range and filters in the address, so a link can open the dashboard on a view. */
export function DashboardExample({ urlState = false }: { urlState?: boolean }) {
  // Before the dashboard first reads its settings.
  useState(seedSegments)
  return (
    <div className="dashboard-host">
      {!urlState && (
        <details className="steps">
          <summary>Guided steps</summary>
          <ol>
            {STEPS.map((step) => (
              <li key={step.id} data-step={step.id}>
                <strong>{step.title}.</strong> {step.text}
              </li>
            ))}
          </ol>
        </details>
      )}
      <Dashboard api={API_BASE} siteId={SITE_ID} favicons={icon} syncPreferences={false} urlState={urlState} />
    </div>
  )
}

export default DashboardExample
