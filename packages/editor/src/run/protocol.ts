import { frameDocument, literal } from '../web-frame'
import { formatRunValues } from './format'

type RunLevel = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'result' | 'exception'
export interface RunLine {
  level: RunLevel
  text: string
}
export interface RunMessage {
  run: number
  lines: RunLine[]
  ready: boolean
  done: boolean
}
const KIND = 'orden-run'
const LEVELS: readonly string[] = ['log', 'info', 'warn', 'error', 'debug', 'result', 'exception']
const MAX_LINE = 2_000
export function parseRunMessage(data: unknown, run: number): RunMessage | null {
  if (typeof data !== 'object' || data === null) return null
  const message = data as Record<string, unknown>
  if (message.orden !== KIND || message.run !== run) return null
  if (!Array.isArray(message.lines)) return null
  const lines: RunLine[] = []
  for (const entry of message.lines) {
    if (typeof entry !== 'object' || entry === null) return null
    const line = entry as Record<string, unknown>
    if (typeof line.text !== 'string') return null
    if (typeof line.level !== 'string' || !LEVELS.includes(line.level)) return null
    const text = line.text
    lines.push({
      level: line.level as RunLevel,
      text: text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text,
    })
  }
  return { run, lines, ready: message.ready === true, done: message.done === true }
}
export function runnerDocument(code: string, run: number, script: string): string {
  return frameDocument({
    head: `<meta http-equiv="Content-Security-Policy" content="${RUNNER_POLICY}">
<title>Orden runner</title>`,
    program: runnerProgram(code, run),
    script,
  })
}
const RUNNER_POLICY =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:; form-action 'none'"
function runnerProgram(code: string, run: number): string {
  return `(function () {
  var RUN = ${run}
  var CODE = ${literal(code)}
  var RUNNER = ${literal(WORKER)}

  function said(text) {
    parent.postMessage(
      { orden: '${KIND}', run: RUN, lines: [{ level: 'exception', text: text }], ready: true, done: true },
      '*',
    )
  }

  var worker
  try {
    worker = new Worker(URL.createObjectURL(new Blob([RUNNER], { type: 'text/javascript' })))
  } catch (error) {
    said(String(error))
    return
  }
  worker.onmessage = function (event) { parent.postMessage(event.data, '*') }
  worker.onerror = function (event) {
    event.preventDefault()
    said(event.message || 'the code could not be run')
  }
  worker.postMessage({ run: RUN, code: CODE })
})()`
}
const WORKER = `self.onmessage = function (event) {
  self.onmessage = null
  var RUN = event.data.run
  var CODE = event.data.code
  var format = ${String(formatRunValues)}

  var waiting = []
  var pending = false
  var sentAt = -Infinity

  function post(batch, ready, done) {
    self.postMessage({ orden: '${KIND}', run: RUN, lines: batch, ready: ready, done: done })
  }

  function send(done) {
    pending = false
    var batch = waiting
    waiting = []
    if (!batch.length && !done) return
    sentAt = performance.now()
    post(batch, false, done)
  }

  var drain = new MessageChannel()
  drain.port1.onmessage = function () { send(false) }

  function add(level, text) {
    if (waiting.length > 600) return
    waiting.push({ level: level, text: text })
    if (performance.now() - sentAt >= 100) return send(false)
    if (pending) return
    pending = true
    drain.port2.postMessage(0)
  }

  function report(error) {
    add('exception', format([error], true))
  }

  var levels = ['log', 'info', 'warn', 'error', 'debug']
  for (var i = 0; i < levels.length; i++) {
    (function (level) {
      console[level] = function () {
        add(level, format(Array.prototype.slice.call(arguments)))
      }
    })(levels[i])
  }
  console.dir = console.log
  console.trace = console.log

  self.onerror = function (message, source, line, column, error) {
    if (error) report(error)
    else add('exception', String(message))
    return true
  }

  self.addEventListener('unhandledrejection', function (event) {
    event.preventDefault()
    report(event.reason)
  })

  function done(value) {
    if (value !== undefined) add('result', format([value], true))
    send(true)
  }

  function failed(error) {
    report(error)
    send(true)
  }

  var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

  function compiled(Made, code) {
    try {
      return new Made(code)
    } catch (error) {
      return null
    }
  }

  function start() {
    try {
      if (compiled(Function, CODE)) return done((0, eval)(CODE))
      var single = compiled(AsyncFunction, 'return (' + CODE + '\\n)')
      var body = single || new AsyncFunction(CODE)
      body().then(function (value) { done(single ? value : undefined) }, failed)
    } catch (error) {
      failed(error)
    }
  }

  var gate = new MessageChannel()
  gate.port1.onmessage = start
  post([], true, false)
  gate.port2.postMessage(0)
}`
