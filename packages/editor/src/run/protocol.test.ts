import { createContext, runInContext, runInNewContext } from 'node:vm'
import { describe, expect, test } from 'vitest'
import { parseRunMessage, runnerDocument } from './protocol'

const message = (extra: Record<string, unknown> = {}) => ({
  orden: 'orden-run',
  run: 7,
  lines: [{ level: 'log', text: 'hi' }],
  done: false,
  ...extra,
})
describe('reading a message from the sandbox', () => {
  test('takes the lines and whether the run is over', () => {
    expect(parseRunMessage(message({ done: true }), 7)).toEqual({
      run: 7,
      lines: [{ level: 'log', text: 'hi' }],
      ready: false,
      done: true,
    })
  })
  test('reads the word that says the code is about to start', () => {
    const first = parseRunMessage(message({ lines: [], ready: true }), 7)
    expect(first).toMatchObject({ ready: true, done: false, lines: [] })
  })
  test.each([
    [message(), 8],
    [{ type: 'webpackHot' }, 7],
    [message({ orden: 'something-else' }), 7],
    ['hello', 7],
    [null, 7],
    [message({ lines: 'hi' }), 7],
    [message({ lines: [{ level: 'log' }] }), 7],
    [message({ lines: [{ level: 'shout', text: 'hi' }] }), 7],
    [message({ lines: [null] }), 7],
  ])('%j', (input, extra) => expect(parseRunMessage(input, extra)).toBeNull())
  test('reads a batch with no lines in it, which is how a run ends quietly', () => {
    expect(parseRunMessage(message({ lines: [], done: true }), 7)?.done).toBe(true)
  })
})
const SCRIPT = 'window.ranTheFrameScript = true'
const made = (code: string, run = 1) => runnerDocument(code, run, SCRIPT)
const programOf = (html: string) => /<script type="text\/plain" id="orden-frame">([\s\S]*?)<\/script>/.exec(html)?.[1]
describe('the document the sandbox runs', () => {
  test('leaves the code nothing to reach', () => {
    const html = made('1 + 1')
    expect(html).toContain("default-src 'none'")
    expect(html).toContain("form-action 'none'")
  })
  test('carries no style, which its own policy refuses', () => {
    const html = made("document.body.style.color = 'red'")
    const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? ''
    expect(policy).toContain("default-src 'none'")
    expect(policy).not.toMatch(/style-src/)
    const page = html.replace(programOf(html) ?? '', '').replace(`<script>${SCRIPT}</script>`, '')
    expect(page).not.toMatch(/<style|<link|\sstyle\s*=/i)
  })
  test('runs nothing inline but the frame script: the program is text it evaluates', () => {
    const html = made('1 + 1')
    const scripts = [...html.matchAll(/<script([^>]*)>/g)].map((one) => one[1]?.trim())
    expect(scripts).toEqual(['type="text/plain" id="orden-frame"', ''])
    expect(html).toContain(`<script>${SCRIPT}</script>`)
    expect(html.indexOf('orden-frame')).toBeLessThan(html.indexOf(`<script>${SCRIPT}`))
  })
  function ran(code: string): Promise<string[]> {
    class Blob {
      constructor(readonly parts: string[]) {}
    }
    class Worker {
      onmessage?: (event: object) => void
      constructor(private readonly source: Blob) {}
      postMessage(data: unknown) {
        const postMessage = (out: unknown) => this.onmessage?.({ data: out })
        const self = { postMessage, MessageChannel, performance, console: {}, addEventListener: () => undefined }
        const context = createContext(self) as { onmessage: (event: object) => void }
        runInContext(`var self = globalThis\n${this.source.parts.join('')}`, context)
        context.onmessage({ data })
      }
    }
    return new Promise((settle) => {
      const said: string[] = []
      const postMessage = (data: unknown) => {
        const message = parseRunMessage(data, 42)
        said.push(...(message?.lines ?? []).map(({ level, text }) => `${level} ${text}`))
        if (message?.done) settle(said)
      }
      const page = { parent: { postMessage }, Blob, URL: { createObjectURL: (blob: Blob) => blob }, Worker }
      runInNewContext(programOf(made(code, 42)) ?? '', page)
    })
  }
  test.each([
    ["console.log('hi', 1)\n2 + 2", ['log hi 1', 'result 4']],
    ['let a = 1', []],
    ['await 3', ['result 3']],
    ['await 3; 4', []],
    ["throw new Error('no')", ['exception Error: no']],
    ["await 1; throw new Error('no')", ['exception Error: no']],
    ['let a =', ["exception SyntaxError: Unexpected token '}'"]],
    ["({ get a() { throw new Error('no') } })", ['result [Object]']],
  ])('runs %j in a worker, says what came of it and ends', async (code, wanted) =>
    expect(await ran(code)).toEqual(wanted),
  )
  test('cannot be escaped from by code that closes the script element', () => {
    const html = made('const tag = "</script><script>alert(1)</script>"')
    expect(html.match(/<\/script>/g)).toHaveLength(2)
    expect(html).not.toContain('alert(1)</script>')
  })
  test('cannot be escaped from by code that opens an HTML comment', () => {
    expect(made('// <!--')).not.toContain('<!--')
  })
  test('hands the code through as itself, quotes and newlines and all', () => {
    const code = 'console.log(\'a\\nb\')\n`back` + "tick"'
    const html = made(code)
    const literal = /var CODE = (".*")\n/.exec(html)?.[1]
    expect(literal).toBeDefined()
    expect(JSON.parse((literal ?? '""').replace(/\\u003c/g, '<'))).toBe(code)
  })
})
