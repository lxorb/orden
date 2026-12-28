import { providePort, type Source, whenPortProvided } from '@orden/contracts'
import { untrack } from 'svelte'
import { log } from '../../platform/src/api'
import { nowhere } from './overlays'
import { leaveField } from './portal'

export interface Drawn {
  readonly source: Source
  readonly drawn: () => readonly (HTMLElement | null | undefined)[]
}
let note = $state.raw<(path: string) => 'none' | 'open' | 'shut'>(() => 'shut')
let pass = $state.raw<() => boolean>(() => false)
whenPortProvided('lock.note', (asked) => (note = asked))
whenPortProvided('lock.pass', (asked) => (pass = asked))
const pathOf = (source: Exclude<Source, string>) => ('note' in source ? source.note.path : source.path)
export function readable(source: Source): boolean {
  if (typeof source === 'string') return source !== 'pass' || pass()
  const path = pathOf(source)
  return path === null || note(path) !== 'shut'
}
function opened(source: Source): boolean {
  if (typeof source === 'string') return readable(source)
  const path = pathOf(source)
  return path !== null && note(path) === 'open'
}
const nameOf = (source: Source) => (typeof source === 'string' ? source : 'note' in source ? source.note : source.path)
const hidden = new WeakMap<HTMLElement, { of: unknown; at: HTMLElement | null }>()
function hide(node: HTMLElement, source: Source): void {
  if (hidden.has(node)) return
  const at = document.activeElement
  hidden.set(node, { of: nameOf(source), at: at instanceof HTMLElement && node.contains(at) ? at : null })
  leaveField(node)
  node.inert = true
  node.style.setProperty('display', 'none', 'important')
  for (const media of node.querySelectorAll<HTMLMediaElement>('video, audio')) media.pause()
}
function show(node: HTMLElement): void {
  const was = hidden.get(node)
  if (!was) return
  hidden.delete(node)
  node.inert = false
  node.style.removeProperty('display')
  if (was.at && nowhere()) was.at.focus({ preventScroll: true })
}
function veil({ source, drawn }: Drawn, open: boolean, close: () => void): void {
  const nodes = drawn().filter((one) => !!one)
  const may = readable(source)
  const gone = may && !opened(source) && nodes.some((one) => hidden.get(one)?.of === nameOf(source))
  if (!may) for (const one of nodes) hide(one, source)
  else if (gone && open) untrack(close)
  else if (!gone && open) for (const one of nodes) show(one)
}
let held: readonly (() => void)[] = []
export function veiled(of: Drawn, open: boolean, close: () => void): void {
  $effect(() => veil(of, open, close))
  if (!open) return
  $effect(() => {
    held = [...held, close]
    return () => (held = held.filter((one) => one !== close))
  })
}
export function closeHeld(): void {
  for (const close of held)
    try {
      close()
    } catch (error) {
      log('error', `a layer did not close at sign-out: ${String(error)}`)
    }
}
providePort('shell.card', (source, close) =>
  $effect.root(() => {
    $effect(() => {
      if (!readable(source)) untrack(close)
    })
  }),
)
