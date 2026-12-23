import { NOT_JSON } from './refused'

interface Asked {
  req: { raw: Request }
}
export const MOST_BODY_BYTES = 8 * 1024 * 1024
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export async function objectBody(source: Asked): Promise<Record<string, unknown> | null | undefined> {
  const raw = await textAtMost(source.req.raw, MOST_BODY_BYTES)
  if (raw === null) return null
  const parsed = parsedOr(raw)
  return parsed === undefined || isObject(parsed) ? parsed : null
}
export async function jsonAtMost(
  source: Asked,
  most: number,
  tooLarge: string,
): Promise<{ sent: unknown } | { error: string }> {
  const raw = await textAtMost(source.req.raw, most)
  if (raw === null) return { error: tooLarge }
  const sent = parsedOr(raw)
  return sent === undefined ? { error: NOT_JSON } : { sent }
}
export function cursorIn(asked: string | undefined): number {
  const cursor = Math.floor(Number(asked ?? 0))
  return Number.isFinite(cursor) && cursor > 0 ? cursor : 0
}
export function listIn(raw: string | null | undefined): unknown[] | null {
  const parsed = parsedOr(raw)
  return Array.isArray(parsed) ? parsed : null
}
export function objectIn(raw: string | null | undefined): Record<string, unknown> | null {
  const parsed = parsedOr(raw)
  return isObject(parsed) ? parsed : null
}
function parsedOr(raw: string | null | undefined): unknown {
  if (raw === null || raw === undefined) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
export async function textAtMost(source: Request | Response, limit: number): Promise<string | null> {
  const bytes = await bytesAtMost(source, limit)
  return bytes === null ? null : new TextDecoder().decode(bytes)
}
const FIRST_ROOM = 64 * 1024
export async function bytesAtMost(source: Request | Response, limit: number): Promise<ArrayBuffer | null> {
  const declared = Number(source.headers.get('content-length') ?? '')
  if (declared > limit) return null
  if (!source.body) return new ArrayBuffer(0)
  const reader: { read(): Promise<{ done: boolean; value?: unknown }>; cancel(): Promise<void> } =
    source.body.getReader()
  let kept = new Uint8Array(Math.min(declared || 0, FIRST_ROOM))
  let held = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return held === kept.length ? kept.buffer : kept.buffer.slice(0, held)
      if (!(value instanceof Uint8Array)) continue
      const next = held + value.length
      if (next > limit) return null
      if (next > kept.length) {
        const wider = new Uint8Array(Math.max(next, Math.min(declared || limit, kept.length * 2)))
        wider.set(kept)
        kept = wider
      }
      kept.set(value, held)
      held = next
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}
export interface Body {
  sent: Readonly<Record<string, unknown>>
  problem: string | null
  text(name: string, limit: number): string | undefined
  nullableText(name: string, limit: number): string | null | undefined
  flag(name: string): boolean | undefined
  count(name: string): number | undefined
  texts(name: string, most: number, limit: number): string[] | undefined
}
export async function readBody(source: Asked): Promise<Body> {
  const sent = await objectBody(source)
  const fields = sent ?? {}
  let problem: string | null = sent ? null : 'send a JSON object'
  function wrong(sentence: string): void {
    problem ??= sentence
  }
  function present(name: string): boolean {
    return Object.hasOwn(fields, name) && fields[name] !== undefined
  }
  function textOf(name: string, limit: number): string | undefined {
    const value = fields[name]
    if (typeof value !== 'string') {
      wrong(`${name} must be text`)
      return undefined
    }
    if (value.length > limit) {
      wrong(`${name} is longer than ${limit} characters`)
      return undefined
    }
    return value
  }
  return {
    sent: fields,
    get problem() {
      return problem
    },
    text(name, limit) {
      return present(name) ? textOf(name, limit) : undefined
    },
    nullableText(name, limit) {
      if (!present(name)) return undefined
      return fields[name] === null ? null : textOf(name, limit)
    },
    flag(name) {
      if (!present(name)) return undefined
      const value = fields[name]
      if (typeof value !== 'boolean') {
        wrong(`${name} must be true or false`)
        return undefined
      }
      return value
    },
    count(name) {
      if (!present(name)) return undefined
      const value = fields[name]
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        wrong(`${name} must be a number`)
        return undefined
      }
      return value
    },
    texts(name, most, limit) {
      if (!present(name)) return undefined
      const value = fields[name]
      if (!Array.isArray(value)) {
        wrong(`${name} must be a list`)
        return undefined
      }
      if (value.length > most) {
        wrong(`${name} holds at most ${most} entries`)
        return undefined
      }
      if (!value.every((one) => typeof one === 'string' && one.length <= limit)) {
        wrong(`${name} must be a list of text`)
        return undefined
      }
      return value as string[]
    },
  }
}
