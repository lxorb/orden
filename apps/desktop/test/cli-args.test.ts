import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test } from 'vitest'

const CLI = join(import.meta.dirname, '../../cli/orden.mjs')
async function ran(words: string[], answer: unknown = { ok: true, value: {} }, config?: string) {
  let body = ''
  const server = createServer((request, response) => {
    request.on('data', (chunk: Buffer) => (body += chunk.toString()))
    request.on('end', () => response.end(JSON.stringify(answer)))
  })
  await new Promise<void>((settle) => server.listen(0, '127.0.0.1', settle))
  const { port } = server.address() as AddressInfo
  const home = mkdtempSync(join(tmpdir(), 'orden-cli-'))
  const file = join(home, '.config/so.orden.Orden/automation.json')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ port, secret: 's', pid: 1 }))
  const plain = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('ORDEN_')))
  const where = config === undefined ? { ORDEN_ENDPOINT: file } : { HOME: home, XDG_CONFIG_HOME: config }
  const child = spawn(process.execPath, [CLI, ...words], { cwd: home, env: { ...plain, ...where } })
  let out = ''
  let err = ''
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()))
  const status = await new Promise<number | null>((settle) => child.on('close', settle))
  server.close()
  const sent = body ? (JSON.parse(body) as { verb: string; args: Record<string, unknown>; rest?: string[] }) : null
  return { out, err, status, sent }
}

const FRONT = '---\nstatus: draft\n---\n# Plan'
test.each<[string, string[], Record<string, unknown>, string[]]>([
  ['content that opens with front matter', ['new', 'Plan', '--content', FRONT], { content: FRONT }, ['Plan']],
  ['content that is -h', ['append', 'a.md', '--content', '-h', '--yes'], { content: '-h', yes: true }, ['a.md']],
  ['content after =', ['append', 'a.md', '--content=--help'], { content: '--help' }, ['a.md']],
  ['flags after a bare --', ['search', '--', '--json', '-h'], {}, ['--json', '-h']],
  ['a word after a switch', ['new', '--silent', 'Plan'], { silent: '' }, ['Plan']],
  ['a switch before a flag', ['new', 'P', '--append', '--content', 'x'], { append: '', content: 'x' }, ['P']],
  ['a switch turned off', ['new', 'Plan', '--silent=false'], { silent: 'false' }, ['Plan']],
])('%s reaches the app as it was typed', async (_, words, args, rest) => {
  expect((await ran(words)).sent).toMatchObject({ verb: words[0], args, rest })
})
test('help is asked for by a flag of its own', async () => {
  expect((await ran(['append', 'log.md', '-h'])).sent?.verb).toBe('verbs')
  expect((await ran(['--help'])).sent?.verb).toBe('verbs')
})
test.each([
  [
    { status: 'ok', result: { tabs: [{ id: 't1', title: 'Docs' }] } },
    { out: 't1\tDocs\n', err: '', status: 0 },
  ],
  [
    { status: 'error', code: 'failed', message: 'no browser' },
    { out: '', err: 'no browser\n', status: 1 },
  ],
  [
    { status: 'needs_approval', summary: 'Approve?' },
    { out: '', err: 'Approve?\n', status: 1 },
  ],
])('an answer %o is a success only when it was done', async (answer, said) => {
  expect(await ran(['browser_tabs'], answer)).toMatchObject(said)
})
test.skipIf(process.platform !== 'linux').each(['', 'relative/config'])(
  'an XDG_CONFIG_HOME of "%s" is passed over for ~/.config, as the app does',
  async (config) => {
    const { status, sent } = await ran(['tags'], undefined, config)
    expect(status).toBe(0)
    expect(sent).not.toBeNull()
  },
)
