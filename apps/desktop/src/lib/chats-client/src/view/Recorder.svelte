<script lang="ts">
  import type { Filed } from '../shapes'
  import { host } from './host'
  import { elapsed } from '../../../platform/src/api'
  import { MOST_VOICE_SECONDS } from '@orden/chats/limits'
  import { onMount, untrack } from 'svelte'
  import { message as errorWords } from '../../../ui-kit/src/api'
  import { recordVoice, type Voice } from '../voice'
  import { Glyph } from '../../../chat-kit/src/api'

  const {
    who,
    draft,
    onsend,
    ondone,
  }: {
    who: string | null
    draft: string
    onsend: (files: readonly Filed[]) => void
    ondone: () => void
  } = $props()
  const at = untrack(() => ({ who, draft }))
  let recording: Voice | null = null
  let started = $state(0)
  let now = $state(0)
  let refused = $state<string | null>(null)
  let sending = $state(false)
  let ticking = $state.raw<ReturnType<typeof setInterval>>()
  const stopTicking = () => {
    clearInterval(ticking)
    ticking = undefined
  }
  onMount(() => {
    let gone = false
    recordVoice(at, stopTicking)
      .then((one) => {
        if (gone) {
          void one.drop()
          return
        }
        recording = one
        started = now = performance.now()
      })
      .catch((error: unknown) => (refused = errorWords(error, 'Record')))
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
      else if (event.key === 'Enter' || host().pressed('chat.record', event)) void send()
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', keys, true)
    ticking = setInterval(() => {
      now = performance.now()
      if (started && (now - started) / 1000 >= MOST_VOICE_SECONDS) void send()
    }, 250)
    return () => {
      gone = true
      window.removeEventListener('keydown', keys, true)
      stopTicking()
      if (recording) void recording.keep().catch(() => undefined)
    }
  })
  export async function send(): Promise<void> {
    const one = recording
    if (!one || sending) return
    sending = true
    recording = null
    try {
      const files = await one.keep()
      if (files.length) onsend(files)
    } catch (error) {
      refused = errorWords(error, 'Record')
      return
    } finally {
      sending = false
    }
    ondone()
  }
  export function cancel(): void {
    void recording?.drop()
    recording = null
    ondone()
  }
</script>

<div class="recorder" role="status">
  {#if refused}
    <span class="refused">{refused}</span>
    <button type="button" class="orden-glyph" aria-label="Close" onclick={ondone}><Glyph name="close" /></button>
  {:else}
    {#if ticking !== undefined}<span class="dot" aria-hidden="true"></span>{/if}
    <span class="time">{elapsed(started ? (now - started) / 1000 : 0)}</span>
    <span class="grow"></span>
    <button type="button" class="orden-glyph" aria-label="Delete" onclick={cancel}><Glyph name="close" /></button>
    <button type="button" class="send" aria-label="Send" disabled={sending || !started} onclick={() => void send()}
      ><Glyph name="send" /></button
    >
  {/if}
</div>

<style>
  .recorder {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 40px;
    padding: 0 var(--space-1) 0 var(--space-3);
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--danger);
    animation: breathe 1.4s var(--ease-in-out) infinite;
  }
  @keyframes breathe {
    50% {
      opacity: 0.35;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dot {
      animation: none;
    }
  }
  .time {
    color: var(--text-strong);
    font-variant-numeric: tabular-nums;
  }
  .grow {
    flex: 1;
  }
  .refused {
    flex: 1;
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .send {
    --glyph-size: 16px;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-ink);
    transition: transform var(--dur-fast) var(--ease-spring);
  }
  .send:active:not(:disabled) {
    transform: scale(0.92);
  }
</style>
