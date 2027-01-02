import { mount, unmount } from 'svelte'
import { SvelteSet } from 'svelte/reactivity'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import { SHOWN } from '../../../platform/src/shown.svelte'
import { fileNameOf } from '@orden/chats/file-name'

const heard = vi.hoisted(() => ({ wordsInVoice: vi.fn<(bytes: ArrayBuffer) => Promise<string>>() }))
vi.mock('../voice', () => heard)
vi.mock('./urls.svelte', () => ({ fileUrl: () => 'blob:voice' }))
const Voice = (await import('./Voice.svelte')).default
const file = { hash: 'a'.repeat(64), name: fileNameOf('voice.webm'), size: 1, type: 'audio/webm', seconds: 42 }
const front = new SvelteSet<string>()
let target: HTMLElement
let shown: ReturnType<typeof mount>
Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
  configurable: true,
  get: () => 0,
  set: () => undefined,
})
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(1) })),
  )
  target = document.body.appendChild(document.createElement('div'))
  front.add('tab')
  const context = new Map([[SHOWN, () => front.has('tab')]])
  shown = mount(Voice, { target, context, props: { chat: 'chat', file } })
})
afterEach(() => {
  void unmount(shown)
  target.remove()
  vi.unstubAllGlobals()
  heard.wordsInVoice.mockReset()
})
function later<T>() {
  let settled: { done: (value: T) => void; fail: (error: unknown) => void } = {
    done: () => undefined,
    fail: () => undefined,
  }
  const promise = new Promise<T>((done, fail) => (settled = { done, fail }))
  return { promise, ...settled }
}
const transcribe = () => target.querySelector<HTMLButtonElement>('button[aria-label=Transcribe]')
describe('transcribing a voice message (lxorb/orden-issues#1920)', () => {
  test('shows it is busy until the words come, then the words', async () => {
    const words = later<string>()
    heard.wordsInVoice.mockReturnValue(words.promise)
    transcribe()?.click()
    await settle()
    expect(transcribe()?.disabled).toBe(true)
    expect(transcribe()?.getAttribute('aria-busy')).toBe('true')
    expect(target.querySelector('.loading[role=status]')).not.toBeNull()
    words.done('see you at nine')
    await settle()
    expect(target.querySelector('.loading')).toBeNull()
    expect(target.querySelector('.heard-words')?.textContent).toBe('see you at nine')
    expect(transcribe()?.disabled).toBe(false)
  })
  test('says what failed and offers Retry, which tries again', async () => {
    heard.wordsInVoice.mockRejectedValueOnce(new Error('No speech engine'))
    transcribe()?.click()
    await settle()
    const failed = target.querySelector('.heard-failed[role=alert]')
    expect(failed?.textContent).toContain('No speech engine')
    const words = later<string>()
    heard.wordsInVoice.mockReturnValueOnce(words.promise)
    failed?.querySelector<HTMLButtonElement>('button')?.click()
    await settle()
    expect(target.querySelector('.heard-failed')).toBeNull()
    expect(target.querySelector('.loading')).not.toBeNull()
    words.done('found it')
    await settle()
    expect(target.querySelector('.heard-words')?.textContent).toBe('found it')
    expect(heard.wordsInVoice).toHaveBeenCalledTimes(2)
  })
})
describe('the playhead (lxorb/orden-issues#1920)', () => {
  test('stands in every frame where the sound is, and no longer asks with its tab away or once it stops (lxorb/orden-issues#3483)', async () => {
    const now = vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'get')
    const audio = target.querySelector('audio')
    audio?.dispatchEvent(new Event('play'))
    for (const share of [25, 50]) {
      now.mockReturnValue((42 * share) / 100)
      await settle()
      expect(target.querySelector<HTMLElement>('.head')?.style.left).toBe(`${share}%`)
    }
    const rests = async () => {
      await settle()
      now.mockClear()
      await settle()
      expect(now).not.toHaveBeenCalled()
    }
    front.clear()
    await rests()
    front.add('tab')
    await settle()
    expect(now).toHaveBeenCalled()
    audio?.dispatchEvent(new Event('pause'))
    await rests()
    now.mockRestore()
  })
  test('sits on the wave and moves with the arrow keys', async () => {
    const slider = target.querySelector<HTMLElement>('[role=slider]')
    const head = () => target.querySelector<HTMLElement>('.head')?.style.left
    expect(head()).toBe('0%')
    slider?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await settle()
    expect(head()).toBe('100%')
    slider?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    slider?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await settle()
    expect(slider?.getAttribute('aria-valuenow')).toBe('5')
    expect(target.querySelectorAll('.bar').length).toBeLessThan(64)
  })
})
