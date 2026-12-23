import type { Edit } from '@orden/scan/search/replace'
import { unixLines } from '../../documents/src/api'
import { changeText } from '../../file-writes/src/api'
import { invoke, look } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { closeScratchpad, shown } from './is.svelte'
import { joined } from './words'

class Scratchpad {
  private asked: Promise<string> | null = null
  line: number | null = null
  where(): Promise<string> {
    this.asked ??= invoke<string>('scratchpad_path').catch((error: unknown) => {
      this.asked = null
      throw error
    })
    return this.asked
  }
  show(line: number | null = null, take = true) {
    this.line = line
    shown.show(take)
  }
  async asNote(): Promise<void> {
    const path = await this.where()
    closeScratchpad()
    await workspace.open(path, { asNote: true })
  }
  async text(): Promise<string> {
    return (await workspace.noteText(await this.where())) ?? ''
  }
  async append(words: string): Promise<void> {
    const path = await this.where()
    const { kind } = await changeText(workspace, path, (now) => joined(now, words))
    if (kind === 'left') throw new Error(`${path} would not read`)
  }
  async replace(before: string, edits: readonly Edit[]): Promise<boolean> {
    const { kind } = await changeText(workspace, await this.where(), (now) => (now === before ? [...edits] : null))
    return kind !== 'left'
  }
  async onDisk(): Promise<string> {
    const path = await this.where()
    const open = workspace.documentAt(path)
    if (open?.dirty) await workspace.saveNow(open, path)
    const read = await look(path)
    if (read.kind !== 'text') throw new Error(`${path} would not read`)
    return unixLines(read.text)
  }
  async arrived(over: string, edits: readonly Edit[]): Promise<string | null> {
    const { kind, after } = await changeText(workspace, await this.where(), (_now, past) => past(over, edits))
    return kind === 'written' ? after : null
  }
}
export const scratchpad = new Scratchpad()
