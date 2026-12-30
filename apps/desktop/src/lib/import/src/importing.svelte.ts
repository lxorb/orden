import { askSheet, onceLoaded, type PandocPicture, type PickedFile, pressLoaded, unawaited } from '@orden/contracts'
import { joinPath, spaceHolding } from '../../platform/src/api'
import { busy, message } from '../../ui-kit/src/api'
import { storeBeside, workspace } from '../../workspace/src/api'
import { importDocument } from './document'
import { keepPictures } from './pandoc-pictures'
import { detect } from './read'
import { insideFolder, pickedFolder, sourcesFrom } from './sources'
import type { Rows } from './table'

const bringing = onceLoaded(() => import('./migrating.svelte'))
const running = onceLoaded(() => import('./run.svelte'))
class Importing {
  open = $state(false)
  reading = $state(false)
  asks = $state.raw<{ readonly of: 'pandoc' | 'table'; readonly name: string } | null>(null)
  error = $state<string | null>(null)
  bring: (rows?: Rows) => void = () => undefined
  show() {
    void askSheet('import')
    this.open = true
  }
  close() {
    this.open = false
    this.asks = null
    this.error = null
  }
  async take(picked: readonly PickedFile[]) {
    if (!picked.length || this.reading) return
    this.reading = true
    this.error = null
    try {
      const sources = await sourcesFrom(insideFolder(picked))
      const format = await detect(sources)
      if (!this.open) return
      const { migrating } = await pressLoaded(bringing)
      this.bring = (rows) => {
        this.close()
        unawaited(migrating.picked(picked, sources, rows))
      }
      if (format === 'pandoc' || format === 'table')
        this.asks = { of: format, name: pickedFolder(picked) ?? picked[0]?.name ?? '' }
      else this.bring()
    } catch (error) {
      if (this.open) this.error = message(error, 'That export could not be read.')
    } finally {
      this.reading = false
    }
  }
  async appleNotes() {
    this.close()
    await (await pressLoaded(bringing)).migrating.appleNotes()
  }
  async todoist(token: string, completed: boolean) {
    if (!token.trim()) return
    this.close()
    await (await pressLoaded(bringing)).migrating.todoist(token.trim(), completed)
  }
  async readWithPandoc() {
    const imported = await importDocument()
    if (!imported) return
    const root = await (await pressLoaded(running)).importRoot()
    const markdown = await withPictures(imported, joinPath(root, imported.name))
    workspace.openWords(imported.name, markdown, spaceHolding(workspace.spaces, root)?.id ?? null)
    this.close()
  }
}
async function withPictures(
  imported: { markdown: string; pictures: PandocPicture[] },
  notePath: string,
): Promise<string> {
  if (!imported.pictures.length) return imported.markdown
  const { markdown, lost } = await keepPictures(imported.markdown, imported.pictures, (bytes, name) =>
    storeBeside(bytes.slice().buffer, notePath, name),
  )
  unawaited(workspace.loadTree())
  if (lost) busy.failed('That picture could not be read.')
  return markdown
}
export const importing = new Importing()
