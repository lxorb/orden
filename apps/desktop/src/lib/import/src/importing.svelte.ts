import { askSheet, type PandocPicture, type PickedFile, unawaited } from '@orden/contracts'
import { relativeTo, rootedAt, invoke, joinPath } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { busy, message, prompt } from '../../ui-kit/src/api'
import { moveTargets } from '../../tree/src/api'
import { workspace } from '../../workspace/src/api'
import { macNotes, todoistAccount } from './api'
import { importDocument } from './document'
import { folderNameFor, nameOfFormat } from './folder-name'
import { keepPictures } from './pandoc-pictures'
import { counts, type Counts, type FormatId, type ImportPlan } from './plan'
import { detect, readAs } from './read'
import { insideFolder, sourcesFrom, tooMuch, type Source } from './sources'
import { safeName } from './names'
import type { Rows } from './table'

export type Stage = 'waiting' | 'reading' | 'ready'
interface Read {
  plan: ImportPlan
  folder?: string
  sources?: Source[]
}
interface Fault {
  said: string
  noAccess?: boolean
}
const unreadable = (error: unknown): Fault => ({ said: message(error, 'That export could not be read.') })
const named = (plan: ImportPlan): Read => ({ plan, folder: nameOfFormat(plan.format), sources: [] })
class Importing {
  open = $state(false)
  stage = $state<Stage>('waiting')
  format = $state<FormatId | null>(null)
  plan = $state.raw<ImportPlan | null>(null)
  error = $state<string | null>(null)
  root = $state<string | null>(null)
  folder = $state('')
  under = $state('')
  rows = $state<Rows>('table')
  noAccess = $state(false)
  private sources: Source[] = []
  private turn: object | null = null
  readonly counts = $derived<Counts>(this.plan ? counts(this.plan) : { notes: 0, files: 0, folders: 0, bytes: 0 })
  readonly spaceName = $derived(rootedAt(workspace.spaces, this.root)?.name ?? '')
  show() {
    void askSheet('import')
    this.open = true
    if (this.stage === 'waiting') this.root = landing()
  }
  close() {
    this.open = false
    if (this.stage === 'reading') this.forget()
  }
  forget() {
    this.turn = null
    this.stage = 'waiting'
    this.noAccess = false
    this.sources = []
    this.plan = null
    this.format = null
    this.error = null
    this.folder = ''
    this.rows = 'table'
  }
  private async reading(read: () => Promise<Read>, fault: (error: unknown) => Fault): Promise<void> {
    const turn = (this.turn = {})
    this.stage = 'reading'
    this.error = null
    this.noAccess = false
    try {
      const { plan, folder, sources } = await read()
      if (this.turn !== turn) return
      this.plan = plan
      this.format = plan.format
      if (folder !== undefined) this.folder = folder
      if (sources) this.sources = sources
      this.stage = 'ready'
      if (this.sources.length && tooMuch(counts(plan).bytes)) this.error = 'That export is too big to read in one go.'
    } catch (error) {
      if (this.turn !== turn) return
      const { said, noAccess } = fault(error)
      this.stage = 'waiting'
      this.error = said
      this.noAccess = noAccess === true
    }
  }
  async take(picked: readonly PickedFile[]) {
    if (!picked.length) return
    this.root ??= landing()
    await this.reading(async () => {
      const sources = await sourcesFrom(insideFolder(picked))
      const format = await detect(sources)
      if (!format) throw new Error('Nothing in there can be read as notes.')
      const plan = await readAs(format, sources, { rows: this.rows })
      return { plan, folder: folderNameFor(picked, format), sources }
    }, unreadable)
  }
  async readMac() {
    const apple = await macNotes()
    await this.reading(async () => named(await apple.readMacNotes()), apple.notesFault)
  }
  async readTodoist(token: string, completed: boolean) {
    const said = token.trim()
    if (!said) return
    await this.reading(
      async () => {
        const todoist = await todoistAccount()
        return named(todoist.planOf(await todoist.readTodoistAccount(fetch, said, { completed })))
      },
      (error) => ({ said: message(error, 'Todoist could not be reached.') }),
    )
  }
  async openAccess() {
    await invoke('open_full_disk_access').catch(() => undefined)
  }
  readonly needsPandoc = $derived(this.format === 'pandoc')
  async readWithPandoc() {
    const imported = await importDocument()
    if (!imported) return
    const root = await this.pandocRoot()
    const home = rootedAt(workspace.spaces, root)?.id ?? null
    if (root === null && imported.pictures.length) busy.failed('That picture could not be read.')
    const markdown =
      root === null ? imported.markdown : await this.withPictures(imported, joinPath(root, imported.name))
    workspace.openBlank(imported.name, markdown, home)
    this.open = false
    this.forget()
  }
  private async pandocRoot(): Promise<string | null> {
    const asked = this.root
    const known = rootedAt(workspace.spaces, asked) !== undefined
    if (asked !== null && known && canWriteAt(asked)) return asked
    const found = landing()
    if (found !== null || workspace.spaces.length) return found
    const made = await workspace.draftHome(null).catch(() => null)
    return made !== null && canWriteAt(made) ? made : null
  }
  private async withPictures(
    imported: { markdown: string; pictures: PandocPicture[] },
    notePath: string,
  ): Promise<string> {
    if (!imported.pictures.length) return imported.markdown
    const { storeBeside } = await import('../../workspace/src/api')
    const { markdown, lost } = await keepPictures(imported.markdown, imported.pictures, (bytes, name) =>
      storeBeside(bytes.slice().buffer, notePath, name),
    )
    unawaited(workspace.loadTree())
    if (lost) busy.failed('That picture could not be read.')
    return markdown
  }
  setRows(rows: Rows) {
    if (this.rows === rows) return
    this.rows = rows
    void this.reading(async () => ({ plan: await readAs('table', this.sources, { rows }) }), unreadable)
  }
  async chooseTarget() {
    const targets = moveTargets({
      moving: '',
      tree: workspace.tree,
      spaces: workspace.spaces,
      here: workspace.activeSpace?.root ?? null,
    }).filter((target) => canWriteAt(target.id))
    const into = await prompt.find({ title: 'Import into', options: [...targets] })
    if (!into) return
    const space = workspace.spaces.find((one) => into === one.root || into.startsWith(`${one.root}/`))
    this.root = space?.root ?? this.root
    this.under = space && into !== space.root ? relativeTo(space.root, into) : ''
  }
  async run() {
    const plan = this.plan
    const root = this.root
    if (!plan || !root) return
    const folder = [this.under, this.folder.trim() && safeName(this.folder)].filter(Boolean).join('/')
    if (!canWriteAt(folder ? joinPath(root, folder) : root)) {
      this.error = 'That import could not be written.'
      return
    }
    const app = plan.format === 'todoist' ? 'Todoist' : nameOfFormat(plan.format)
    const own = app !== 'Imported'
    const label = plan.format === 'todoist' ? 'my Todoist account' : own ? `my ${app} export` : 'the files I picked'
    this.open = false
    this.forget()
    const { startImport } = await import('./run.svelte')
    await startImport({
      name: app,
      label,
      title: own ? app : 'Files',
      into: { root, folder, kept: this.under },
      read: () => Promise.resolve({ plan }),
    })
  }
}
function landing(): string | null {
  const open = workspace.activeSpace?.root ?? null
  if (open !== null && canWriteAt(open)) return open
  return workspace.spaces.find((space) => canWriteAt(space.root))?.root ?? null
}
export const importing = new Importing()
