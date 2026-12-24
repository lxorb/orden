import { noMoreThan, type Thread } from '../../../ai-providers/src/api'

export function allows(thread: Pick<Thread, 'only' | 'without'>, tool: string): boolean {
  return !thread.without?.includes(tool) && (thread.only === undefined || thread.only.includes(tool))
}
export const reachOf = ({ without, only, space }: Pick<Thread, 'only' | 'without' | 'space'>) => ({
  ...(without?.length ? { without } : {}),
  ...(only ? { only } : {}),
  ...(space ? { space } : {}),
})
interface Bounds {
  mode: Thread['mode']
  only?: readonly string[]
  without?: readonly string[]
}
export function keptUnder(parent: Bounds, child: Thread): void {
  const without = [...new Set([...(parent.without ?? []), ...(child.without ?? [])])]
  if (without.length) child.without = without
  const only =
    parent.only && child.only ? child.only.filter((one) => parent.only?.includes(one)) : (parent.only ?? child.only)
  if (only) child.only = [...only]
  child.mode = noMoreThan(child.mode, parent.mode) ?? parent.mode
}
