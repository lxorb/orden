import { api, account, type Published, type PublishedView, type PublishOptions } from '../../accounts/src/api'
import { message } from '../../ui-kit/src/api'

export const NOT_PUBLISHED = 'Protected notes are not published.'
interface Held {
  published: Published | null
  known: boolean
}
class Publishing {
  held = $state.raw<Record<string, Held>>({})
  working = $state<string | null>(null)
  error = $state<string | null>(null)
  of(note: string): Published | null {
    return this.held[note]?.published ?? null
  }
  known(note: string): boolean {
    return this.held[note]?.known ?? false
  }
  private keep(note: string, published: Published | null) {
    this.held = { ...this.held, [note]: { published, known: true } }
  }
  async look(space: string, note: string) {
    const token = account.accountToken
    if (!token || this.known(note)) return
    try {
      this.keep(note, (await api.notePublished(token, space, note)).published)
    } catch {
      this.held = { ...this.held, [note]: { published: null, known: false } }
    }
  }
  private async work(note: string, run: (token: string) => Promise<Published | null>) {
    const token = account.accountToken
    if (!token || this.working !== null) return
    this.working = note
    this.error = null
    try {
      this.keep(note, await run(token))
      await account.loadSpaces().catch(() => undefined)
    } catch (error) {
      this.error = message(error, 'could not reach the server')
    } finally {
      this.working = null
    }
  }
  publish(space: string, note: string, options?: Partial<PublishOptions>, camera?: PublishedView) {
    return this.work(note, async (token) => (await api.publishNote(token, space, note, options, camera)).published)
  }
  unpublish(space: string, note: string) {
    return this.work(note, async (token) => {
      await api.unpublishNote(token, space, note)
      return null
    })
  }
}
export const publishing = new Publishing()
