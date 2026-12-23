import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { fenceCode, fenceLanguage, fenceNear } from '../fence'
import { lazyPart } from '../lazy-part'

const RUNNABLE = new Set(['js', 'javascript', 'mjs', 'cjs'])
export const isRunnableLanguage = (language: string): boolean => RUNNABLE.has(language.trim().toLowerCase())
export interface RunnableFence {
  from: number
  to: number
  code: string
}
export function runnableFenceAt(state: EditorState, pos: number): RunnableFence | null {
  const node = fenceNear(state, pos)
  if (!node || !isRunnableLanguage(fenceLanguage(state, node))) return null
  return {
    from: state.doc.lineAt(node.from).from,
    to: state.doc.lineAt(Math.min(node.to, state.doc.length)).to,
    code: fenceCode(state, node),
  }
}
const runner = lazyPart(
  () => import('./run'),
  (module) => module.runExtension,
)
export const runExtension = () => runner.extension()
export const runFence = (view: EditorView, fence: RunnableFence): boolean =>
  runner.isIn(view.state) && runner.command((module) => (on: EditorView) => module.runFence(on, fence))(view)
export function runFenceAtCursor(view: EditorView): boolean {
  const fence = runnableFenceAt(view.state, view.state.selection.main.head)
  return fence !== null && runFence(view, fence)
}
