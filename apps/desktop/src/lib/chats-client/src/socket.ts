import type { SyncSignIn } from '@orden/contracts'
import type { Logged, Who } from '@orden/chats'
import { serverFrameOf, socketPath, text, type ClientFrame } from '@orden/chats/wire'
import { shutOut } from '@orden/sync-core'
import { BASE } from '../../accounts/src/api'
import { Line } from '../../platform/src/late'

export interface Heard {
  events(events: Logged[]): void
  behind(seq: number): void
  typing(who: Who, parent: string | undefined): void
  here(who: Who[]): void
  profile(who: Who): void
  scheduled(): void
  state(open: boolean): void
  ended(): void
}
export interface Live {
  typing(parent?: string): boolean
  close(): void
}
export class ChatSocket implements Live {
  private readonly line: Line
  private greeted = false
  constructor(
    chat: string,
    signIn: SyncSignIn,
    device: string | null,
    since: () => number,
    private readonly heard: Heard,
  ) {
    this.line = new Line(
      { url: `${BASE}${socketPath(chat)}`, signIn, device },
      {
        opened: () => {
          this.say({ t: 'hello', since: since() })
          this.greet(true)
        },
        heard: (said) => typeof said === 'string' && this.hear(said),
        closed: (code) => {
          this.greet(false)
          if (!shutOut(code)) return
          this.line.close()
          heard.ended()
        },
      },
    )
  }
  typing(parent?: string): boolean {
    return this.say(parent ? { t: 'typing', parent } : { t: 'typing' })
  }
  close(): void {
    this.line.close()
    this.greet(false)
  }
  private greet(open: boolean): void {
    if (this.greeted === open) return
    this.greeted = open
    this.heard.state(open)
  }
  private say(frame: ClientFrame): boolean {
    return this.line.send(text(frame))
  }
  private hear(said: string): void {
    const frame = serverFrameOf(said)
    if (!frame) return
    switch (frame.t) {
      case 'events':
        this.heard.events(frame.events)
        break
      case 'behind':
        this.heard.behind(frame.seq)
        break
      case 'typing':
        this.heard.typing(frame.who, frame.parent)
        break
      case 'here':
        this.heard.here(frame.who)
        break
      case 'profile':
        this.heard.profile(frame.who)
        break
      case 'scheduled':
        this.heard.scheduled()
        break
      case 'read':
      case 'placed':
      case 'refused':
        break
    }
  }
}
