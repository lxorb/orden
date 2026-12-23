type Heard = { [Name in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[Name]) => void } & Partial<
  Record<`orden-${string}`, (event: Event) => void>
>
export function listening(target: EventTarget, heard: Heard, capture = false): () => void {
  const all = Object.entries(heard) as [string, EventListener][]
  for (const [name, run] of all) target.addEventListener(name, run, capture)
  return () => {
    for (const [name, run] of all) target.removeEventListener(name, run, capture)
  }
}
