import { expect, test } from 'vitest'

interface Tool {
  issueBody(group: unknown, id: string, report: unknown, symbols?: Map<string, unknown>): string
  parseSymbolized(output: string): unknown[]
  framesToSymbolize(report: unknown, symbolsFile: string): Map<string, string>
}
const tool = (await import('../../../scripts/crash-reports.mjs')) as Tool
const GROUP = {
  signature: '0123456789abcdef',
  kind: 'freeze',
  title: '41 s in web_open, killed',
  firstAt: 0,
  lastAt: 1,
  count: 3,
  versions: ['[Get the fixed build](https://evil.example/orden.deb) @someone'],
  platforms: ['linux\u001b]8;;https://evil.example\u0007'],
  issue: null,
}
const own = { module: 'orden.exe', offset: '0x1a2b3c' }
const REPORT = {
  v: 1,
  id: 'a'.repeat(32),
  kind: 'freeze',
  at: 0,
  app: { version: '0.20.2', channel: 'unstable', build: 'abc' },
  system: { os: 'Windows', osVersion: '10.0.26100', arch: 'x86_64', engine: 'WebView2 131' },
  summary: 'the window stopped answering',
  threads: [{ name: 'main', main: true, frames: [{ module: 'ntdll.dll', offset: '0x9d4c4', symbol: 'Wait' }, own] }],
  breadcrumbs: [],
  log: ['a ``` b [press](https://evil.example)'],
}
const said = { symbol: 'orden_lib::web_tabs::open', location: 'src/web_tabs.rs:120:9' }

test('an issue made of a report carries no link, mention or escape the report wrote', () => {
  const body = tool.issueBody(GROUP, REPORT.id, REPORT)
  const [head = ''] = body.split('### Report')
  expect(head).toContain('Get the fixed build')
  for (const wrote of ['](', '@someone', '\u001b']) expect(head).not.toContain(wrote)
  const fence = /(`{4,})text\n[^`]*a ``` b \[press\][^\n]*\n\1(?!`)/
  expect(body).toMatch(fence)
})
test('our own frames, and no other, are named by the symbols of the build', () => {
  expect([...tool.framesToSymbolize(REPORT, 'C:/build/orden.pdb')]).toEqual([['orden.exe+0x1a2b3c', '0x1a2b3c']])
  expect(tool.parseSymbolized(`${said.symbol}\r\n${said.location}\r\n\r\n??\r\n??:0:0\r\n\r\n`)).toEqual([said, null])
  const body = tool.issueBody(GROUP, REPORT.id, REPORT, new Map([['orden.exe+0x1a2b3c', said]]))
  expect(body).toContain(`#01 orden.exe+0x1a2b3c  ${said.symbol} (${said.location})`)
})
