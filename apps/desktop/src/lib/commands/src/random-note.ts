import { isMarkdownPath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

export function randomChoices(): string[] {
  const open = workspace.active?.path
  return workspace.notes
    .map((one) => one.path)
    .filter(
      (path) => path !== open && isMarkdownPath(path) && !workspace.excluded.has(path) && !workspace.archive.has(path),
    )
}
export function openRandomNote(roll = Math.random()): void {
  const choices = randomChoices()
  const path = choices[Math.floor(roll * choices.length)]
  if (path !== undefined) void workspace.open(path)
}
