import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { ImportDialog } from '../src/dashboard/views/ImportDialog'
import { createApiClient } from '../src/dashboard/api'
import { fakeApi } from './dashboard-fixtures'
import { waitFor } from './dashboard-helpers'
import { click, render, settled } from './react-render'

const FIXTURES = join(import.meta.dirname, 'fixtures/import')

/** Puts a file into the dialog's file input, the way a drop or a file picker does. */
async function dropFile(name: string, text: string): Promise<void> {
  const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('no file input')
  const file = new File([text], name, { type: name.endsWith('.json') ? 'application/json' : 'text/csv' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await settled()
}

/** The source button named `label` on the first step of the dialog. */
const sourceChoice = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('.analytik-source-choice')].find((b) => b.textContent.includes(label))

function renderImport(api = fakeApi()) {
  const client = createApiClient('/api', api.fetcher)
  return render(
    <ImportDialog
      client={client}
      sites={api.state.sites}
      open
      onClose={() => undefined}
      onImported={() => undefined}
      onOpen={() => undefined}
    />,
  )
}

describe('Import from another tool', () => {
  it('imports a Simple Analytics export into a new site and reports what was stored', async () => {
    const api = fakeApi()
    await renderImport(api)
    await click(sourceChoice('Simple Analytics'))
    await settled()
    const csv = readFileSync(join(FIXTURES, 'simple-analytics.csv'), 'utf8')
    await dropFile('simple-analytics.csv', csv)

    const button = await waitFor(() =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        /^Import \d+ visits?$/.test(b.textContent),
      ),
    )
    await click(button)
    await waitFor(() =>
      (document.querySelector('.analytik-login-lede')?.textContent ?? '').startsWith('Imported into') ? true : null,
    )
    expect(api.find('POST', '/sites/').some((r) => r.path.endsWith('/import'))).toBe(true)
  })

  it('says what is wrong with a file and stays on the files step', async () => {
    await renderImport()
    await click(sourceChoice('GoatCounter'))
    await settled()
    await dropFile('visits.csv', 'hostname,path\nexample.com,/\n')
    const alert = await waitFor(() => document.querySelector('[role="alert"]'))
    expect(alert.textContent).toContain('lacks the column date')
    expect(document.querySelector('.analytik-source-head')?.textContent).toContain('GoatCounter')
  })
})
