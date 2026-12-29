import { chunks } from './bound'
import { note } from './failed'

const AT_ONCE = 50
export async function inRounds<One, Answer>(
  all: readonly One[],
  ask: (one: One) => Promise<Answer>,
): Promise<Answer[]> {
  const heard: Answer[] = []
  for (const round of chunks(all, AT_ONCE)) heard.push(...(await Promise.all(round.map(ask))))
  return heard
}
export async function askObject(
  namespace: DurableObjectNamespace | undefined,
  id: string,
  request: () => Request,
  failed: (error: unknown) => void = () => undefined,
  until = Infinity,
): Promise<Response | null> {
  if (!namespace) return null
  for (let asked = 0; asked === 0 || (asked === 1 && Date.now() < until); asked++) {
    try {
      return await namespace.get(namespace.idFromName(id)).fetch(request())
    } catch (error) {
      failed(error)
    }
  }
  return null
}
export const LATE = Symbol('no answer in time')
export async function inTime<T>(answer: Promise<T>, patience: number): Promise<T | typeof LATE> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<typeof LATE>((tell) => {
    timer = setTimeout(() => tell(LATE), patience)
  })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}
export type InTurn = <T>(work: () => Promise<T>) => Promise<T>
export function turns(): InTurn {
  let last: Promise<unknown> = Promise.resolve()
  return (work) => {
    const turn = last.then(work)
    last = turn.catch(() => undefined)
    return turn
  }
}
const ALARM_AGAIN = 60_000
export async function onAlarm(
  ctx: DurableObjectState,
  at: string,
  work: () => Promise<void>,
  wake = (when: number) => ctx.storage.setAlarm(when),
): Promise<void> {
  try {
    await work()
  } catch (error) {
    note(at, error, null)
    await wake(Date.now() + ALARM_AGAIN)
  }
}
export function amended<Held extends object>(
  socket: WebSocket,
  heldBy: (socket: WebSocket) => Held | null,
  change: Partial<Held>,
): Held | null {
  const held = heldBy(socket)
  if (!held) return null
  const now = { ...held, ...change }
  socket.serializeAttachment(now)
  return now
}
export function endRight(socket: WebSocket, code: number, reason: string): void {
  socket.serializeAttachment(null)
  socket.close(code, reason)
}
export async function erasedOf(
  namespace: DurableObjectNamespace | undefined,
  ids: readonly string[],
  erase: (id: string) => Promise<Response | null>,
): Promise<string[]> {
  if (!namespace) return [...ids]
  const heard = await inRounds(ids, erase)
  return ids.filter((_, at) => heard[at]?.ok === true)
}
