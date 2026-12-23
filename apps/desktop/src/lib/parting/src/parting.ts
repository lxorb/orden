type Turn = 'words' | 'work' | 'last' | 'end'
const owing: Record<Turn, Set<() => void>> = { words: new Set(), work: new Set(), last: new Set(), end: new Set() }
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
export const GIVE_UP = 3000
let leaving = false
export function leave(gone: boolean): void {
  leaving = gone
}
export const isLeaving = () => leaving
const underway = new Set<Promise<unknown>>()
export function writing(work: Promise<unknown>): void {
  const done = work.then(
    () => undefined,
    () => undefined,
  )
  underway.add(done)
  void work.finally(() => underway.delete(done))
}
let words: Promise<boolean> = Promise.resolve(false)
export function keepsWords(work: Promise<boolean>): void {
  words = work.catch(() => false)
  writing(work)
}
export const wordsKept = () => words
export function stillWriting(): boolean {
  return underway.size > 0
}
export async function written(): Promise<void> {
  while (underway.size) await Promise.all(underway)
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
