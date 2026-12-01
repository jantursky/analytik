// Turns the Playwright JSON report into GitHub warnings for tests that passed only on a retry, so a flaky test is
// visible in the run's summary instead of hiding behind a green check. Usage: node scripts/flaky-annotations.js [report.json]
import { existsSync, readFileSync } from 'node:fs'

/** Every test that ended `flaky`, as `{ title, file, line }`. */
export function flakyTests(report) {
  const found = []
  const walk = (suite, path) => {
    const here = suite.title && !suite.title.endsWith('.ts') ? [...path, suite.title] : path
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        if (test.status === 'flaky') {
          found.push({ title: [...here, spec.title].join(' › '), file: spec.file ?? suite.file, line: spec.line ?? 1 })
        }
      }
    }
    for (const child of suite.suites ?? []) walk(child, here)
  }
  for (const suite of report.suites ?? []) walk(suite, [])
  return found
}

export function annotations(report) {
  return flakyTests(report).map(
    ({ title, file, line }) =>
      `::warning file=apps/example/e2e/${file},line=${line},title=Flaky e2e test::${title} passed only on a retry`,
  )
}

if (process.argv[1]?.endsWith('flaky-annotations.js')) {
  const path = process.argv[2] ?? 'apps/example/test-results/report.json'
  if (existsSync(path)) {
    const lines = annotations(JSON.parse(readFileSync(path, 'utf8')))
    for (const line of lines) console.log(line)
    console.log(
      lines.length === 0 ? 'No e2e test needed a retry.' : `${lines.length} e2e test(s) passed only on a retry.`,
    )
  } else console.log(`No report at ${path}.`)
}
