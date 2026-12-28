// The release's only gate: publishing needs a successful CI run of the tagged commit.
//   node scripts/ci-gate.js <commit sha> <tag>   waits for CI and exits 1 unless it succeeded
//   node scripts/ci-gate.js <commit sha> <tag> --runs '<json>' --attempt <n>   prints the decision for these runs
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const INTERVAL_MS = 30_000
// CI may not have started yet (up to 3 minutes) or still be running (up to 45).
const MISSING_AFTER = 6
const GIVE_UP_AFTER = 90

/** `publish`, `wait` or the reason to fail, from the CI runs of a commit (newest first). */
function decide(runs, attempt, sha, tag) {
  // A pull request's run tests a merge commit, not the tagged one.
  const own = runs.filter((run) => run.event === 'push' || run.event === 'workflow_dispatch')
  if (own.some((run) => run.status === 'completed' && run.conclusion === 'success')) return 'publish'
  const start = `Start one with: gh workflow run ci.yml --ref ${tag}, then run the release again.`
  if (own.length === 0) return attempt < MISSING_AFTER ? 'wait' : `No CI run for commit ${sha}. ${start}`
  if (own.some((run) => run.status !== 'completed')) {
    return attempt < GIVE_UP_AFTER ? 'wait' : `CI for commit ${sha} did not finish in time. ${start}`
  }
  return `CI for commit ${sha} ended with ${own[0].conclusion}. Fix it or rerun CI, then run the release again.`
}

const list = (sha) =>
  execFileSync(
    'gh',
    ['run', 'list', '--workflow', 'ci.yml', '--commit', sha, '--limit', '20', '--json', 'status,conclusion,event'],
    { encoding: 'utf8' },
  )

const [sha, tag, ...rest] = process.argv.slice(2)
if (!sha || !tag) {
  console.error('usage: node scripts/ci-gate.js <commit sha> <tag>')
  process.exit(2)
}

if (rest[0] === '--runs') {
  console.log(decide(JSON.parse(rest[1]), Number(rest[3] ?? 1), sha, tag))
} else {
  for (let attempt = 1; ; attempt++) {
    const verdict = decide(JSON.parse(list(sha)), attempt, sha, tag)
    if (verdict === 'publish') break
    if (verdict !== 'wait') {
      console.error(verdict)
      process.exit(1)
    }
    console.log(`Waiting for CI of ${sha}`)
    await sleep(INTERVAL_MS)
  }
  console.log(`CI succeeded for ${sha}`)
}
