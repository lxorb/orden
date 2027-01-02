import type { FileRef } from '@orden/chats'
import { untrack } from 'svelte'
import { host } from './host'
import { store } from './source.svelte'
import { fileUrl } from './urls.svelte'

const RATES = [1, 1.5, 2] as const
class Sound {
  on = $state(false)
  at = $state(0)
  length = $state<number | null>(null)
  held = $state(false)
  private readonly audio = new Audio()
  readonly end: () => void
  constructor(
    chat: string,
    readonly message: string,
    readonly hash: string,
  ) {
    const { audio } = this
    const view = store().open(chat)
    const rest = (stays: boolean) => stays || player.rest(this)
    audio.onplay = audio.onpause = () => {
      this.on = !audio.paused
      this.look()
    }
    audio.onended = () => {
      if (!this.held) this.jump(0)
    }
    audio.onloadedmetadata = () => (this.length = Number.isFinite(audio.duration) ? audio.duration : null)
    this.end = $effect.root(() => {
      const url = $derived(fileUrl(chat, hash))
      $effect(() => {
        audio.defaultPlaybackRate = audio.playbackRate = player.rate
      })
      $effect(() => {
        if (!url) return
        audio.src = url
        audio.currentTime = untrack(() => this.at)
      })
      $effect(() => {
        if (!url) return
        if (this.on) audio.play().catch(() => (this.on = !audio.paused))
        else audio.pause()
      })
      $effect(() => void view.stands(message).then(rest))
      $effect(() => void host().staysOpen(chat).then(rest))
      return () => {
        audio.pause()
        view.close()
      }
    })
  }
  look(): void {
    if (!this.held) this.at = this.audio.currentTime
  }
  jump(to: number): void {
    if (Number.isFinite(to)) this.audio.currentTime = this.at = to
  }
}
class Player {
  private now = $state.raw<Sound | null>(null)
  rate = $state<(typeof RATES)[number]>(1)
  of(message: string, { hash }: FileRef): Sound | null {
    return this.now?.message === message && this.now.hash === hash ? this.now : null
  }
  take(chat: string, message: string, file: FileRef): Sound {
    const held = this.of(message, file)
    if (held) return held
    this.rest(this.now)
    return (this.now = new Sound(chat, message, file.hash))
  }
  step(): void {
    this.rate = RATES[(RATES.indexOf(this.rate) + 1) % RATES.length] ?? 1
  }
  rest(sound: Sound | null): void {
    if (this.now !== sound) return
    sound?.end()
    this.now = null
  }
}
export const player = new Player()
