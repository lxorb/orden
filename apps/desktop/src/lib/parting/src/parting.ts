type Turn = 'words' | 'work' | 'last' | 'end' | 'gone'
const owing: Record<Turn, Set<() => void>> = {
  words: new Set(),
  work: new Set(),
  last: new Set(),
  end: new Set(),
  gone: new Set(),
}
export function owes(turn: Turn, write: () => void): void {
  owing[turn].add(write)
}
export function eachAlone<One>(many: Iterable<One>, run: (one: One) => void): void {
  for (const one of many) {
    try {
      run(one)
    } catch (error) {
      reportError(error)
    }
  }
}
function write(...turns: Turn[]): void {
  for (const turn of turns) eachAlone(owing[turn], (one) => one())
}
export const surfacesToWords = () => write('words')
export const writeOwed = () => write('words', 'work', 'last')
export const settleUp = () => write('words', 'work', 'last', 'end')
export const goodbye = () => write('gone')
export const GIVE_UP = 3000
let leaving = false
export function leave(gone: boolean): void {
  leaving = gone
}
export const isLeaving = () => leaving
const underway = new Set<Promise<unknown>>()
export function underWay<T>(work: Promise<T>): Promise<T> {
  const over = () => void underway.delete(done)
  const done = work.then(over, over)
  underway.add(done)
  return work
}
export function writing(work: Promise<unknown>): void {
  void underWay(work).then()
}
let words: Promise<boolean> = Promise.resolve(false)
export function keepsWords(work: Promise<boolean>): void {
  words = work.catch((error: unknown) => {
    reportError(error)
    return false
  })
  writing(work)
}
export const wordsKept = () => words
export function stillWriting(): boolean {
  return underway.size > 0
}
const nextTask = () =>
  new Promise<void>((go) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      go()
    }
    port2.postMessage(null)
  })
export async function written(): Promise<void> {
  do {
    await Promise.all(underway)
    await nextTask()
  } while (underway.size)
}
let tray: (() => Promise<boolean>) | null = null
export function keptInTray(hide: (() => Promise<boolean>) | null): void {
  tray = hide
}
export function trayKeeper(): (() => Promise<boolean>) | null {
  return tray
}
const tucked = new Set<() => void>()
export const onTuckedAway = (run: () => void) => void tucked.add(run)
export function tuckedAway(): void {
  eachAlone(tucked, (run) => run())
}
