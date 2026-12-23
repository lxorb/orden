import {
  api,
  account,
  type Published,
  type PublishedView,
  type PublishOptions,
  type SignIn,
} from '../../accounts/src/api'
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
    if (!account.me || this.known(note)) return
    try {
      this.keep(note, (await api.notePublished(account.me, space, note)).published)
    } catch {
      this.held = { ...this.held, [note]: { published: null, known: false } }
    }
  }
  private async work(note: string, run: (me: SignIn) => Promise<Published | null>) {
    if (!account.me || this.working !== null) return
    this.working = note
    this.error = null
    try {
      this.keep(note, await run(account.me))
      await account.loadSpaces().catch(() => undefined)
    } catch (error) {
      this.error = message(error, 'could not reach the server')
    } finally {
      this.working = null
    }
  }
  publish(space: string, note: string, options?: Partial<PublishOptions>, camera?: PublishedView) {
    return this.work(note, async (me) => (await api.publishNote(me, space, note, options, camera)).published)
  }
  unpublish(space: string, note: string) {
    return this.work(note, async (me) => {
      await api.unpublishNote(me, space, note)
      return null
    })
  }
}
export const publishing = new Publishing()
