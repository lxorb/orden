import type { Edit } from '@orden/scan/search/replace'
import { unixLines } from '../../documents/src/api'
import { changeText } from '../../file-writes/src/api'
import { joinPath, look, PAD_NOTE, samePath } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import { workspace } from '../../workspace/src/api'
import { closeScratchpad, isScratchpad, padPlaces, padRoot, showScratchpad, shown } from './is.svelte'
import { joined } from './words'

class Scratchpad {
  line: number | null = null
  async where(): Promise<string> {
    const { loose } = await padPlaces()
    const root = padRoot()
    return root === null ? loose : joinPath(root, PAD_NOTE)
  }
  async loose(): Promise<string> {
    return (await padPlaces()).loose
  }
  show(line: number | null = null, take = true) {
    this.line = line
    showScratchpad(take)
  }
  async asNote(): Promise<void> {
    const path = await this.where()
    closeScratchpad()
    await workspace.open(path, { asNote: true })
  }
  async text(): Promise<string> {
    return (await workspace.noteText(await this.where())) ?? ''
  }
  async append(words: string): Promise<string> {
    const path = await this.where()
    const { kind } = await changeText(workspace, path, (now) => joined(now, words))
    if (kind === 'left') throw new Error(`${path} would not read`)
    return path
  }
  async onDisk(): Promise<string> {
    const path = await this.loose()
    const open = workspace.documentAt(path)
    if (open?.dirty) await workspace.saveNow(open, path)
    const read = await look(path)
    if (read.kind !== 'text') throw new Error(`${path} would not read`)
    return unixLines(read.text)
  }
  async arrived(over: string, edits: readonly Edit[]): Promise<string | null> {
    const { kind, after } = await changeText(workspace, await this.loose(), (_now, past) => past(over, edits), {
      arrived: true,
    })
    return kind === 'written' ? after : null
  }
  async turned(over: string): Promise<boolean> {
    const loose = await this.loose()
    const alike = async (note: string) =>
      (await this.onDisk()) === over &&
      !workspace.documentAt(loose)?.dirty &&
      (!over.trim() || unixLines(note) === over)
    const turned = await this.turn((path) => samePath(path, loose), alike)
    if (!turned) await sync.pass()
    return turned
  }
  async follows(): Promise<void> {
    const loose = await this.loose()
    await this.turn((path) => !samePath(path, loose))
  }
  private async turn(from: (path: string) => boolean, may?: (note: string) => Promise<boolean>): Promise<boolean> {
    const to = await this.where()
    const leaves = (path: string | null) => isScratchpad(path) && !samePath(path ?? to, to) && from(path ?? to)
    const tabs = workspace.tabs.filter((one) => leaves(one.path))
    const card = shown.card && leaves(shown.card.path) ? shown.card : null
    if (!card && !tabs.length) return true
    if (may && !(await may((await workspace.noteText(to)) ?? ''))) return false
    const held = await workspace.glance(to)
    if (!held) return false
    const before = await Promise.all(tabs.map((one) => workspace.glance(one.path ?? to)))
    const forCard = card && (await workspace.glance(to))
    const turns = !may || (await may(held.note.text))
    if (turns) {
      for (const { id } of tabs) {
        const tab = workspace.tabById(id)
        if (!tab || !leaves(tab.path)) continue
        const { place } = tab
        workspace.turnTo(tab, held.note, to)
        tab.place = place
      }
      if (tabs.length) workspace.scheduleSession()
    }
    if (turns && card && forCard && card === shown.card) card.turn(forCard, to)
    else forCard?.release()
    for (const one of [held, ...before]) one?.release()
    return turns
  }
}
export const scratchpad = new Scratchpad()
