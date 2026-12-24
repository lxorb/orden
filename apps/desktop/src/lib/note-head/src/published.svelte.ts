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
  async look(synced: Synced) {
    if (this.of(synced.note).published === undefined) await this.lookAgain(synced)
  }
  async lookAgain({ space, note }: Synced) {
    const { me } = account
    const asked = this.of(note)
    if (!me || asked.working) return
    const found = await api.notePublished(me, space, note).catch(() => null)
    if (!found || !me.stands() || this.of(note) !== asked) return
    const held = asked.published ?? null
    const stayed = JSON.stringify(found.published) === JSON.stringify(held)
    this.set(note, stayed ? { published: held } : { published: found.published, error: null })
  }
  private async work(synced: Synced, run: (me: SignIn) => Promise<{ published: Published | null }>) {
    const { me } = account
    const { note } = synced
    if (!me || this.of(note).working) return
    this.set(note, { working: true, error: null })
    try {
      const { published } = await run(me)
      this.set(note, { published })
      await account.loadSpaces().catch(() => undefined)
      if (me.stands()) this.set(note, { working: false })
    } catch (error) {
      if (!me.stands()) return
      this.set(note, { working: false, error: message(error, 'could not reach the server') })
      await this.lookAgain(synced)
    }
  }
  publish(synced: Synced, options?: Partial<PublishOptions>, camera?: PublishedView) {
    return this.work(synced, (me) => api.publishNote(me, synced.space, synced.note, options, camera))
  }
  unpublish(synced: Synced) {
    return this.work(synced, async (me) => {
      await api.unpublishNote(me, synced.space, synced.note)
      return { published: null }
    })
  }
}
export const publishing = new Publishing()
account.forgetWithSession(() => publishing.forget())
