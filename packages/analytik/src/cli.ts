import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { realIo } from './create'
import { MENUBAR_APP, MENUBAR_REPO, type MenubarIo } from './create/menubar'
import { type CliIo, runCli } from './cli/run'

// With inherited output the streams are null, whatever the types say.
const text = (value: string | null | undefined): string => value ?? ''

/** Runs commands for real: output passes straight through, or is collected when the caller wants to read it. */
const processIo: CliIo['create'] = {
  ...realIo,
  run: (command, args, { cwd, capture }) => {
    const result = spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      shell: process.platform === 'win32',
      stdio: capture ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    })
    return { status: result.status ?? 1, output: `${text(result.stdout)}${text(result.stderr)}` }
  },
}

const menubarIo: MenubarIo = {
  platform: process.platform,
  releases: async () => {
    const response = await fetch(`https://api.github.com/repos/${MENUBAR_REPO}/releases?per_page=30`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'analytik-cli' },
    })
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    return (await response.json()) as Awaited<ReturnType<MenubarIo['releases']>>
  },
  download: async (url) => {
    const response = await fetch(url, { headers: { 'user-agent': 'analytik-cli' } })
    if (!response.ok) throw new Error(`Download failed: ${response.status}`)
    const file = join(mkdtempSync(join(tmpdir(), 'analytik-menubar-')), 'app.zip')
    writeFileSync(file, Buffer.from(await response.arrayBuffer()))
    return file
  },
  unzip: (zip) => {
    const out = join(dirname(zip), 'unpacked')
    if (spawnSync('ditto', ['-x', '-k', zip, out], { stdio: 'inherit' }).status !== 0) throw new Error('Unzip failed')
    return out
  },
  install: (unpacked, dir) => {
    const target = join(dir, MENUBAR_APP)
    spawnSync('osascript', ['-e', 'tell application "Analytik Menu Bar" to quit'], { stdio: 'ignore' })
    rmSync(target, { recursive: true, force: true })
    if (spawnSync('ditto', [join(unpacked, MENUBAR_APP), target], { stdio: 'inherit' }).status !== 0) {
      throw new Error(`Could not copy the app into ${dir}`)
    }
    return target
  },
  open: (app) => void spawnSync('open', [app], { stdio: 'ignore' }),
  log: (message) => console.log(message),
}

// The commands live in ./cli/run.ts and run there with fakes in the tests. This file only wires in the real process.
const io: CliIo = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  write: (text) => void process.stdout.write(text),
  env: process.env,
  stdin: process.stdin,
  create: processIo,
  menubar: menubarIo,
}

process.exitCode = await runCli(process.argv.slice(2), io)
