import { type Base, writeBase } from '@orden/bases'
import { folderNotePath } from '../../tree/src/api'
import { basesOn } from '../../gates/src/api'
import { asked, invoke, samePath, joinPath, shownName } from '../../platform/src/api'
import { writeIfAbsent } from '../../file-writes/src/api'
import { workspace } from '../../workspace/src/api'

function databaseBase(status: string, view: string, shown: string): Base {
  return {
    filters: { and: ['file.folder == this.file.folder', 'file.path != this.file.path'] },
    formulas: {},
    properties: shown.toLowerCase() === status ? {} : { [`note.${status}`]: { displayName: shown, kept: {} } },
    summaries: {},
    views: [
      {
        type: 'kanban',
        name: view,
        order: [`note.${status}`],
        sort: [],
        summaries: {},
        groupBy: { property: `note.${status}`, direction: 'ASC' },
        orden: { kept: {}, noneFirst: true, cardSize: 'medium' },
        options: {},
      },
    ],
    orden: {
      properties: {
        [status]: {
          options: [
            { value: 'Not started', group: 'todo' },
            { value: 'In progress', group: 'doing', tone: '5' },
            { value: 'Done', group: 'done', tone: '4' },
          ],
          kept: {},
        },
      },
      kept: {},
    },
    kept: {},
  }
}
export function databaseNote(): string {
  const base = databaseBase('status', 'Board', 'Status')
  return `\`\`\`base\n${writeBase(base).trimEnd()}\n\`\`\`\n`
}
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
export async function createDatabase(folder?: string, named?: string): Promise<void> {
  const dir = folder ?? workspace.activeSpace?.root
  if (!dir || !basesOn() || !(await workspace.takesWritesAt(dir))) return
  if (named === undefined && workspace.startNaming('database', dir)) return
  const wanted = joinPath(dir, await freeFolder(dir, databaseName(named)))
  const path = await asked(async () => {
    const made = folderNotePath(await invoke<string>('fresh_folder', { path: wanted }))
    await writeIfAbsent(made, databaseNote())
    return made
  })
  if (path === null) return
  workspace.undone.record({ kind: 'create', path })
  await workspace.loadTree()
  if (!samePath(dir, workspace.activeSpace?.root)) workspace.device.expand(dir)
  await workspace.open(path)
  workspace.persist()
}
