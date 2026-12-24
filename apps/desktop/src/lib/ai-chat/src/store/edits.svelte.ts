import { without } from '../../../platform/src/api'

export interface Edit {
  id: string
  text: string
}
export class Edits {
  private each = $state.raw<Readonly<Record<string, Edit>>>({})
  of(chat: string | undefined): Edit | null {
    return this.each[chat ?? ''] ?? null
  }
  begin(chat: string, id: string, text: string): void {
    if (this.of(chat)?.id !== id) this.each = { ...this.each, [chat]: { id, text } }
  }
  type(chat: string, text: string): void {
    const now = this.of(chat)
    if (now) this.each = { ...this.each, [chat]: { ...now, text } }
  }
  end(chat: string): void {
    if (this.of(chat)) this.each = without(this.each, chat)
  }
}
