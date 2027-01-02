import { Compartment, type EditorState, type Extension, type StateEffect } from '@codemirror/state'
import { type EditorView, ViewPlugin } from '@codemirror/view'
import { door } from '@orden/markdown/door'
import { stillOn } from './shared'

const views = new Set<EditorView>()
const enrolled = ViewPlugin.define((view: EditorView) => {
  views.add(view)
  return { destroy: () => void views.delete(view) }
})
type Run<Target> = (target: Target) => boolean
export function lazyCommands<Module>(
  fetch: () => Promise<Module>,
  arrived: (module: Module) => void = () => undefined,
) {
  let loaded: Module | null = null
  const load = door(async () => {
    const module = await fetch()
    loaded = module
    arrived(module)
    return module
  })
  return {
    load,
    loaded: () => loaded,
    command:
      <Target extends { readonly state: EditorState }>(pick: (module: Module) => Run<Target>): Run<Target> =>
      (target) => {
        if (loaded) return pick(loaded)(target)
        const still = stillOn(target)
        void load().then((module) => still() && pick(module)(target))
        return true
      },
  }
}
class Part {
  private readonly place = new Compartment()
  private now: Extension = []
  readonly extension = (): Extension => [this.place.of(this.now), enrolled]
  become(now: Extension): StateEffect<unknown> {
    this.now = now
    return this.place.reconfigure(now)
  }
  missingIn(state: EditorState): StateEffect<unknown>[] {
    const held = this.place.get(state)
    return held === undefined || held === this.now ? [] : [this.place.reconfigure(this.now)]
  }
}
const parts: Part[] = []
function partOf(): Part {
  const part = new Part()
  parts.push(part)
  return part
}
function inEveryView(effects: StateEffect<unknown>): void {
  for (const view of views) view.dispatch({ effects })
}
export function withLoadedParts(state: EditorState): EditorState {
  const effects = parts.flatMap((one) => one.missingIn(state))
  return effects.length ? state.update({ effects }).state : state
}
export function lazyPart<Module>(fetch: () => Promise<Module>, extend: (module: Module) => Extension) {
  const part = partOf()
  const late = lazyCommands(fetch, (module) => inEveryView(part.become(extend(module))))
  const again = (): StateEffect<unknown> => {
    const module = late.loaded()
    return part.become(module ? extend(module) : [])
  }
  return { ...late, extension: part.extension, again }
}
const carrying = partOf()
export const carriedParts = carrying.extension
let carried: readonly Extension[] = []
export function carryIntoEditors(extension: Extension): void {
  if (carried.includes(extension)) return
  carried = [...carried, extension]
  inEveryView(carrying.become(carried))
}
