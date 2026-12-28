import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const script = resolve(import.meta.dirname, '../../../scripts/ci-gate.js')
const run = (status: string, conclusion: string, event = 'push') => ({ status, conclusion, event })
const decide = (runs: unknown[], attempt = 10) =>
  execFileSync(
    process.execPath,
    [script, 'abc123', '1.2.0', '--runs', JSON.stringify(runs), '--attempt', String(attempt)],
    { encoding: 'utf8' },
  ).trim()

describe('the release gate', () => {
  it('publishes after a successful run, also one started by hand', () => {
    expect(decide([run('completed', 'success')])).toBe('publish')
    expect(decide([run('completed', 'success', 'workflow_dispatch'), run('completed', 'failure')])).toBe('publish')
  })

  it('fails after a failed or cancelled run, naming the commit', () => {
    expect(decide([run('completed', 'failure')])).toContain('commit abc123 ended with failure')
    expect(decide([run('completed', 'cancelled')])).toContain('ended with cancelled')
  })

  it('waits for a run, then says how to start a missing one', () => {
    expect(decide([], 1)).toBe('wait')
    expect(decide([run('in_progress', '')])).toBe('wait')
    expect(decide([])).toContain('No CI run for commit abc123. Start one with: gh workflow run ci.yml --ref 1.2.0')
    // A pull request's run tested another commit.
    expect(decide([run('completed', 'success', 'pull_request')])).toContain('No CI run')
  })
})
