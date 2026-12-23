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
export function lazyPart<Module>(fetch: () => Promise<Module>, extend: (module: Module) => Extension) {
  const place = new Compartment()
  const part = lazyCommands(fetch, (module) => {
    for (const view of views) view.dispatch({ effects: place.reconfigure(extend(module)) })
  })
  const now = (): Extension => {
    const module = part.loaded()
    return module ? extend(module) : []
  }
  return {
    ...part,
    extension: (start = now()): Extension => [place.of(start), enrolled],
    again: (): StateEffect<unknown> => place.reconfigure(now()),
    isIn: (state: EditorState): boolean => place.get(state) !== undefined,
  }
}
