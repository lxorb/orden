import { hostsReadFor, shownHost } from '@orden/scan/web-address'
import { isRecord, localDate, nameOf, shownName } from '../../../platform/src/api'
import { wordFor } from './words'

export interface Call {
  seq: number
  at: number
  agent: string
  verb: string
  tab: string | null
  url: string | null
  path: string | null
  status: 'ok' | 'needs_approval' | 'error'
}
const KEPT = 200
function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}
export function readCall(line: unknown, seq = 0): Call | null {
  if (!isRecord(line)) return null
  const { at, agent, verb, tab, args, status } = line
  if (typeof at !== 'number' || typeof agent !== 'string' || typeof verb !== 'string') return null
  if (status !== 'ok' && status !== 'needs_approval' && status !== 'error') return null
  if (wordFor(verb) === null) return null
  const named = isRecord(args) ? args : {}
  const url = text(named.url)
  return {
    seq,
    at,
    agent,
    verb,
    tab: text(tab),
    url: url !== null && /^https?:\/\//i.test(url) ? url : null,
    path: text(named.path),
    status,
  }
}
export function callsOf(lines: readonly unknown[], agent: string): Call[] {
  const calls: Call[] = []
  for (let at = lines.length - 1; at >= 0 && calls.length < KEPT; at--) {
    const call = readCall(lines[at], at)
    if (call?.agent === agent) calls.push(call)
  }
  return calls
}
export function today(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10)
}
export function aboutOf(call: Call, titleOf: (tab: string) => string | null): string | null {
  if (call.path !== null) return shownName(nameOf(call.path))
  if (call.url !== null) return shownHost(call.url)
  return call.tab === null ? null : titleOf(call.tab)
}
export async function sessionMarkdown(name: string, calls: readonly Call[]): Promise<string> {
  await hostsReadFor(calls.map((call) => call.url ?? '').join(' '))
  const ordered = [...calls].reverse()
  const first = ordered[0]
  const day = first ? localDate(first.at, { day: 'numeric', month: 'long', year: 'numeric' }) : ''
  const lines = ordered.map((call) => {
    const time = localDate(call.at, { hour: '2-digit', minute: '2-digit' })
    const word = wordFor(call.verb) ?? call.verb
    const link =
      call.path !== null
        ? ` [[${call.path.replace(/\.md$/i, '')}]]`
        : call.url !== null
          ? ` [${shownHost(call.url)}](${call.url})`
          : ''
    const mark = call.status === 'error' ? ' ✗' : call.status === 'needs_approval' ? ' ?' : ''
    return `- ${time} ${word}${link}${mark}`
  })
  return `## ${name}, ${day}\n\n${lines.join('\n')}\n`
}
