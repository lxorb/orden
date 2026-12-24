import type { Terminal } from '@xterm/xterm'
import {
  busy,
  dragged,
  isExplorerDrag,
  isFileDrop,
  isTreeDrag,
  listenOver,
  outsideRows,
  prompt,
} from '../../ui-kit/src/api'
import { quietly } from '../../platform/src/api'
import { carried, clipboardPicture, type Picture, pictureAt, pictureOf } from './images'
import { asksFirst, imageIn, linesIn, pasted, spokenPaths } from './paste'
import type { Source } from './source'

export interface Taker {
  readonly host: HTMLElement
  readonly term: Terminal
  readonly remote: boolean
  readonly online: boolean
  readonly pty: string | null
  readonly carrier: Source | null
  speaker(): Promise<string>
  focus(): void
}
const takesDrop = (transfer: DataTransfer | null): boolean =>
  isTreeDrag(transfer) || isExplorerDrag(transfer) || isFileDrop(transfer)
const some = (pictures: (Picture | null)[]) => pictures.filter((one) => one !== null)
export class Handing {
  constructor(private readonly to: Taker) {
    to.host.addEventListener('paste', (event) => this.pasting(event), true)
    to.host.addEventListener('drop', (event) => this.dropped(event))
    listenOver(to.host, (event) => {
      if (!takesDrop(event.dataTransfer)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    })
  }
  async fromClipboard() {
    const text = await navigator.clipboard.readText().catch(quietly)
    if (text) await this.paste(text)
    else if (!(await this.picture()) && text === undefined) busy.failed('Could not read the clipboard')
  }
  async pictureOrKey(key: string) {
    if (!(await this.picture())) this.to.term.input(key, true)
  }
  private async picture(): Promise<boolean> {
    const picture = await clipboardPicture()
    if (picture) await this.carry([picture])
    return picture !== null
  }
  private pasting(event: ClipboardEvent) {
    event.preventDefault()
    event.stopImmediatePropagation()
    const image = imageIn(event.clipboardData)
    if (image) void this.carry(some([pictureOf(image)]))
    else void this.paste(event.clipboardData?.getData('text/plain') ?? '')
  }
  private async paste(text: string) {
    const { term, pty } = this.to
    if (!text || pty === null) return
    if (asksFirst(text, term.modes.bracketedPasteMode)) {
      const lines = linesIn(text)
      const title = lines === 1 ? 'Paste 1 line?' : `Paste ${lines} lines?`
      const sure = await prompt.confirm({ title, confirmLabel: 'Paste' })
      this.to.focus()
      if (!sure) return
    }
    term.paste(pasted(text))
  }
  private dropped(event: DragEvent) {
    const transfer = event.dataTransfer
    if (this.to.pty === null || !takesDrop(transfer)) return
    event.preventDefault()
    const rows = isTreeDrag(transfer) ? dragged(transfer) : isExplorerDrag(transfer) ? outsideRows(transfer) : null
    const pictures = this.to.remote ? some(rows?.map(pictureAt) ?? [...(transfer?.files ?? [])].map(pictureOf)) : []
    if (pictures.length) void this.carry(pictures)
    else if (rows && !this.to.online) void this.speak(rows)
  }
  private async carry(pictures: Picture[]) {
    const { term, carrier } = this.to
    if (carrier === null || !pictures.length) return
    const paths = await carried(carrier, pictures, await this.to.speaker())
    if (paths !== null && this.to.carrier === carrier) term.paste(paths)
    this.to.focus()
  }
  private async speak(paths: readonly string[]) {
    const { term, pty } = this.to
    if (!paths.length) return
    const shell = await this.to.speaker()
    if (pty !== this.to.pty) return
    const { said, left } = spokenPaths(paths, shell)
    if (said) term.paste(said)
    if (left) busy.failed('A name this shell would misread was left out')
    this.to.focus()
  }
}
