import { isObject, sha256 } from '../../sync-server/src/api'

class Wrong extends Error {}
type Read<T> = (value: unknown, label: string) => T
type Fields = Record<string, Read<unknown>>
type ReadFrom<F extends Fields> = { [K in keyof F]: ReturnType<F[K]> }
const cut = (value: string, most: number) => value.slice(0, most)
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path
function reader<T>(is: (value: unknown) => value is T, what: string): Read<T> {
  return (value, label) => {
    if (!is(value)) throw new Wrong(`${label} must be ${what}`)
    return value
  }
}
const number = reader((value): value is number => Number.isFinite(value), 'a number')
const flag = reader((value) => typeof value === 'boolean', 'true or false')
const words = reader((value) => typeof value === 'string', 'text')
const entries = reader(Array.isArray as (value: unknown) => value is unknown[], 'a list')
const fieldsOf = reader(isObject, 'an object')
const text =
  (most: number, change = (said: string) => said): Read<string> =>
  (value, label) =>
    change(cut(words(value, label), most))
const oneOf = <const T extends string>(...among: readonly T[]) =>
  reader((value): value is T => among.some((one) => one === value), `one of ${among.join(', ')}`)
const list =
  <T>(most: number, read: Read<T>): Read<T[]> =>
  (value, label) =>
    entries(value, label)
      .slice(0, most)
      .map((one, index) => read(one, `${label}[${index}]`))
const maybe =
  <T>(read: Read<T>): Read<T | undefined> =>
  (value, label) =>
    value === undefined || value === null ? undefined : read(value, label)
const object =
  <F extends Fields>(fields: F): Read<ReadFrom<F>> =>
  (value, label) => {
    const sent = fieldsOf(value, label)
    const read = Object.entries(fields).map(([name, one]) => [name, one(sent[name], label ? `${label}.${name}` : name)])
    return Object.fromEntries(read) as ReadFrom<F>
  }
const counts: Read<Record<string, number>> = (value, label) =>
  Object.fromEntries(
    Object.entries(fieldsOf(value, label))
      .slice(0, 50)
      .map(([kind, many]) => [cut(kind, 40), number(many, `${label}.${kind}`)]),
  )
const frame = object({
  module: text(200, baseName),
  offset: text(24, (said) => said.toLowerCase()),
  symbol: maybe(text(500)),
})
const thread = object({ name: text(120), crashed: maybe(flag), main: maybe(flag), frames: list(64, frame) })
const report = object({
  v: reader((value) => value === 1, '1'),
  id: reader((value): value is string => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value), '32 hex digits'),
  kind: oneOf('panic', 'crash', 'freeze', 'engine', 'js', 'exit'),
  at: number,
  app: object({ version: text(64), channel: oneOf('stable', 'unstable'), build: text(64) }),
  system: object({ os: text(40), osVersion: text(64), arch: text(20), engine: text(120) }),
  summary: text(300),
  where: maybe(text(300)),
  doing: maybe(text(300)),
  held: maybe(number),
  killed: maybe(flag),
  process: maybe(text(40)),
  reason: maybe(text(40)),
  threads: maybe(list(64, thread)),
  stack: maybe(text(16 * 1024)),
  breadcrumbs: maybe(list(100, object({ at: number, what: text(300) }))),
  log: maybe(list(200, text(2000))),
  open: maybe(object({ windows: number, kinds: counts })),
  resources: maybe(object({ memory: maybe(number), cpu: maybe(number), uptime: maybe(number) })),
})
export type CrashReport = ReturnType<typeof report>
export function crashReportOf(sent: unknown): CrashReport | string {
  if (!isObject(sent)) return 'send a JSON object'
  try {
    return report(sent, '')
  } catch (error) {
    if (error instanceof Wrong) return error.message
    throw error
  }
}
function withoutNumbers(text: string): string {
  return text.replace(/0x[0-9a-f]+/gi, '0x#').replace(/\d+/g, '#')
}
function withoutPlace(where: string): string {
  return where.replace(/(:\d+){1,2}$/, '')
}
function scriptName(location: string): string {
  const file = baseName(withoutPlace(location).replace(/[?#].*$/, ''))
  return file.replace(/-[\w-]{8}(?=\.[a-z]+$)/, '')
}
export function scriptFrames(stack: string): string[] {
  const frames: string[] = []
  for (const line of stack.split('\n')) {
    if (frames.length === 3) break
    const v8 = /^\s*at\s+(?:(.+?)\s+\()?([^()]+)\)?\s*$/.exec(line)
    const webkit = v8 ? null : /^\s*([^@\s]+)?@(\S+:\d+(?::\d+)?)\s*$/.exec(line)
    const found = v8 ?? webkit
    if (!found) continue
    frames.push(`${found[1] ?? '<anonymous>'} ${scriptName(found[2] ?? '')}`)
  }
  return frames
}
function framesOf({ threads }: CrashReport) {
  const chosen = threads?.find((one) => one.crashed) ?? threads?.find((one) => one.main) ?? threads?.[0]
  return chosen?.frames ?? []
}
function frameName({ module, offset, symbol }: ReturnType<typeof frame>): string {
  return symbol ? `${module}!${symbol}` : `${module}+${offset}`
}
function signingParts(report: CrashReport): string[] {
  switch (report.kind) {
    case 'panic':
      return [withoutPlace(report.where ?? ''), withoutNumbers(report.summary)]
    case 'js':
      return [withoutNumbers(report.summary), ...scriptFrames(report.stack ?? '')]
    case 'crash':
    case 'freeze': {
      const frames = framesOf(report).slice(0, 6).map(frameName)
      return report.kind === 'freeze' ? [...frames, report.doing ?? ''] : frames
    }
    case 'engine':
      return [report.process ?? '', report.reason ?? '']
    case 'exit':
      return [report.system.os]
  }
}
export async function signatureOf(report: CrashReport): Promise<string> {
  return (await sha256([report.kind, ...signingParts(report)].join('\n'))).slice(0, 16)
}
const MOST_TITLE = 200
export function titleOf(report: CrashReport): string {
  const top = framesOf(report)[0]
  const topName = top ? (top.symbol ?? frameName(top)) : null
  const title = (() => {
    switch (report.kind) {
      case 'panic':
        return report.where ? `${report.summary} at ${withoutPlace(report.where)}` : report.summary
      case 'js':
        return report.summary
      case 'crash':
        return topName ? `${report.summary} in ${topName}` : report.summary
      case 'freeze': {
        const held = report.held === undefined ? '' : `${Math.round(report.held / 1000)} s `
        const doing = report.doing ?? topName ?? report.summary
        return `${held}in ${doing}${report.killed ? ', killed' : ''}`
      }
      case 'engine':
        return `${report.process ?? 'engine'} ${report.reason ?? 'failed'}`
      case 'exit':
        return report.system.os
    }
  })()
  return cut(title.replace(/\s+/g, ' ').trim() || report.kind, MOST_TITLE)
}
