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
class Publishing {
  private held = $state.raw<Record<string, Published | null>>({})
  working = $state<string | null>(null)
  error = $state<string | null>(null)
  of(note: string): Published | null {
    return this.held[note] ?? null
  }
  private keep(note: string, published: Published | null) {
    this.held = { ...this.held, [note]: published }
  }
  forget() {
    this.held = {}
    this.working = null
    this.error = null
  }
  async look(space: string, note: string) {
    if (!account.me || note in this.held) return
    try {
      this.keep(note, (await api.notePublished(account.me, space, note)).published)
    } catch {
      return
    }
  }
  private async work(note: string, run: (me: SignIn) => Promise<Published | null>) {
    const { me } = account
    if (!me || this.working !== null) return
    this.working = note
    this.error = null
    try {
      this.keep(note, await run(me))
      await account.loadSpaces().catch(() => undefined)
    } catch (error) {
      this.error = message(error, 'could not reach the server')
    }
    if (me.stands()) this.working = null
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
account.forgetWithSession(() => publishing.forget())
