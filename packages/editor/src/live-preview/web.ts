import { embedClicks } from '../web-frame'
import { OrdenWidget, roomFor } from './widget'

export class WebEmbedWidget extends OrdenWidget {
  constructor(private readonly card: string) {
    super()
  }
  override eq(other: WebEmbedWidget) {
    return other.card === this.card
  }
  toDOM() {
    const holder = document.createElement('span')
    holder.innerHTML = this.card
    const card = holder.firstElementChild
    if (!(card instanceof HTMLElement)) return holder
    const room = roomFor(card)
    this.onDestroy(room, embedClicks(card))
    return room
  }
  override ignoreEvent() {
    return true
  }
}
