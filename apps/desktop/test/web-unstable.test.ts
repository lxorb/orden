import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const WORKFLOW = readFileSync(join(ROOT, '.github/workflows/web-unstable.yml'), 'utf8')
function script(id: string): string {
  const lines = WORKFLOW.split('\n')
  const at = lines.findIndex((line) => line.trim() === `id: ${id}`)
  const run = lines.findIndex((line, index) => index > at && line.trim() === 'run: |')
  const indent = /^ */.exec(lines[run] ?? '')?.[0].length ?? 0
  const body: string[] = []
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && (/^ */.exec(line)?.[0].length ?? 0) <= indent) break
    body.push(line.slice(indent + 2))
  }
  return body.join('\n')
}
interface Version {
  id: string
  annotations: Record<string, string>
}
const MAIN = 'd6bbe05c414b22b79b8ec3d84ec4fb428be3cda1'
const SERVER = 'b'.repeat(40)
const upload = (id: string, main = MAIN, then = 'unstable def5f666da50'): Version => ({
  id,
  annotations: {
    'workers/message': `main ${main} ${then}`,
    'workers/triggered_by': 'upload',
  },
})
const secret = (id: string): Version => ({ id, annotations: { 'workers/triggered_by': 'secret' } })
const bare = (id: string): Version => ({ id, annotations: { 'workers/triggered_by': 'upload' } })
function live(versions: Version[], wanted = ''): { status: number | null; out: string; main: string; server: string } {
  const dir = mkdtempSync(join(tmpdir(), 'web-unstable-'))
  const deployments = versions.map((one, index) => ({
    created_on: `2026-10-${String(10 + index).padStart(2, '0')}T00:00:00Z`,
    versions: [{ version_id: one.id, percentage: 100 }],
  }))
  writeFileSync(join(dir, 'deployments.json'), JSON.stringify(deployments))
  for (const one of versions) writeFileSync(join(dir, `${one.id}.json`), JSON.stringify(one))
  writeFileSync(
    join(dir, 'pnpm'),
    `#!/usr/bin/env bash
case "$3 $4" in
  "deployments list") cat "${dir}/deployments.json" ;;
  "versions view") cat "${dir}/$5.json" ;;
  *) echo "unexpected: $*" >&2; exit 2 ;;
esac
`,
  )
  chmodSync(join(dir, 'pnpm'), 0o755)
  const output = join(dir, 'output')
  writeFileSync(output, '')
  const run = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script('live')], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: output, WANTED: wanted },
    encoding: 'utf8',
  })
  const said = (name: string) => new RegExp(`^${name}=(\\S*)`, 'm').exec(readFileSync(output, 'utf8'))?.[1] ?? ''
  return { status: run.status, out: `${run.stdout}${run.stderr}`, main: said('main'), server: said('server') }
}
describe('which main is live, for the edge to deploy beside', () => {
  test('is the one the live version names, found back through versions that only changed a secret', () => {
    expect(live([upload('one', 'a'.repeat(40)), upload('two'), secret('three')])).toMatchObject({
      status: 0,
      main: MAIN,
      server: MAIN,
    })
  })
  test('comes with the server beside it, which stays until another is asked for', () => {
    const beside = [upload('one', MAIN, `server ${SERVER}`), secret('two')]
    expect(live(beside)).toMatchObject({ status: 0, main: MAIN, server: SERVER })
    expect(live(beside, MAIN)).toMatchObject({ status: 0, main: MAIN, server: MAIN })
  })
  test('a server that does not read is red, in the live version and as asked for', () => {
    expect(live([upload('one', MAIN, `server ${SERVER.slice(1)}`)])).toMatchObject({ status: 1, server: '' })
    expect(live([upload('one')], 'unstable')).toMatchObject({ status: 1, server: '' })
  })
  test('not known is red, never a green run that deployed nothing', () => {
    for (const versions of [[upload('one'), bare('two'), secret('three')], [secret('one')]]) {
      const result = live(versions)
      expect(result).toMatchObject({ status: 1, main: '' })
      expect(result.out).toContain('::error::')
    }
  })
})
