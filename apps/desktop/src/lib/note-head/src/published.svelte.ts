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
interface Noted {
  published: Published | null | undefined
  working: boolean
  error: string | null
}
interface Synced {
  space: string
  note: string
}
const UNKNOWN: Noted = { published: undefined, working: false, error: null }
class Publishing {
  private notes = $state.raw<Readonly<Record<string, Noted>>>({})
  of(note: string | undefined): Noted {
    return this.notes[note ?? ''] ?? UNKNOWN
  }
  private set(note: string, now: Partial<Noted>) {
    this.notes = { ...this.notes, [note]: { ...this.of(note), ...now } }
  }
  forget() {
    this.notes = {}
  }
  async look({ space, note }: Synced) {
    if (!account.me || this.of(note).published !== undefined) return
    const found = await api.notePublished(account.me, space, note).catch(() => null)
    if (found && this.of(note).published === undefined) this.set(note, { published: found.published })
  }
  private async work(note: string, run: (me: SignIn) => Promise<{ published: Published | null }>) {
    const { me } = account
    if (!me || this.of(note).working) return
    this.set(note, { working: true, error: null })
    try {
      const { published } = await run(me)
      this.set(note, { published })
      await account.loadSpaces().catch(() => undefined)
    } catch (error) {
      if (me.stands()) this.set(note, { error: message(error, 'could not reach the server') })
    }
    if (me.stands()) this.set(note, { working: false })
  }
  publish({ space, note }: Synced, options?: Partial<PublishOptions>, camera?: PublishedView) {
    return this.work(note, (me) => api.publishNote(me, space, note, options, camera))
  }
  unpublish({ space, note }: Synced) {
    return this.work(note, async (me) => {
      await api.unpublishNote(me, space, note)
      return { published: null }
    })
  }
}
export const publishing = new Publishing()
account.forgetWithSession(() => publishing.forget())
