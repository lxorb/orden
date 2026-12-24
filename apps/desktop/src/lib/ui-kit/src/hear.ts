type Events = WindowEventMap & DocumentEventMap
type Run<E> = ((event: E) => void) | EventListenerObject
type Ear = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
export function hear(
  on: Ear,
  heard: { [K in keyof Events]?: Run<Events[K]> },
  how?: boolean | AddEventListenerOptions,
): () => void {
  const all = Object.entries(heard) as [string, EventListener][]
  for (const [type, run] of all) on.addEventListener(type, run, how)
  return () => {
    for (const [type, run] of all) on.removeEventListener(type, run, how)
  }
}
export const together =
  (...stops: (() => void)[]) =>
  () => {
    for (const stop of stops) stop()
  }
export const each = <K extends keyof Events>(types: readonly K[], run: Run<Event>) =>
  Object.fromEntries(types.map((type) => [type, run])) as Record<K, Run<Event>>
