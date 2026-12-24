import { folderNotePath } from '../../tree/src/api'
import { basesOn } from '../../gates/src/api'
import { asked, invoke, samePath, joinPath, shownName } from '../../platform/src/api'
import { writeIfAbsent } from '../../file-writes/src/api'
import { HERE, type Into } from '@orden/contracts'
import { workspace } from '../../workspace/src/api'

export const DATABASE_NOTE = `\`\`\`base
filters:
  and:
    - file.folder == this.file.folder
    - file.path != this.file.path
views:
  - type: kanban
    name: Board
    order:
      - note.status
    groupBy:
      property: note.status
      direction: ASC
    orden:
      cardSize: medium
      noneFirst: true
orden:
  properties:
    status:
      options:
        - value: Not started
          group: todo
        - value: In progress
          group: doing
          tone: '5'
        - value: Done
          group: done
          tone: '4'
\`\`\`
`
async function freeFolder(dir: string, wanted: string): Promise<string> {
  let name = wanted
  for (;;) {
    const folder = await workspace.freeNameOnDisk(dir, name)
    const note = await workspace.freeNameOnDisk(dir, `${folder}.md`)
    if (note === `${folder}.md`) return folder
    name = note.slice(0, -'.md'.length)
  }
}
export function databaseName(named: string | undefined): string {
  const typed = shownName((named ?? 'Board').trim())
  const wanted = typed.replace(/[\\/:*?"<>|]/g, '-').trim()
  return /^\.*$/.test(wanted) ? 'Board' : wanted
}
export async function createDatabase(into: Into, named?: string): Promise<void> {
  const dir = into === HERE ? workspace.activeSpace?.root : into
  if (!dir || !basesOn() || !(await workspace.takesWritesAt(dir))) return
  if (named === undefined && workspace.startNaming('database', dir)) return
  const wanted = joinPath(dir, await freeFolder(dir, databaseName(named)))
  const path = await asked(async () => {
    const made = folderNotePath(await invoke<string>('fresh_folder', { path: wanted }))
    await writeIfAbsent(made, DATABASE_NOTE)
    return made
  })
  if (path === null) return
  workspace.undone.record({ kind: 'create', path })
  await workspace.loadTree()
  if (!samePath(dir, workspace.activeSpace?.root)) workspace.device.expand(dir)
  await workspace.open(path)
  workspace.persist()
}
