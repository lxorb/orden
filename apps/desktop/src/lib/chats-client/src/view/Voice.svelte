<script lang="ts">
  import { elapsed, heldWhileShown, onceAFrame } from '../../../platform/src/api'
  import type { FileRef } from '@orden/chats'
  import { WAVE_BARS } from '@orden/chats/limits'
  import { drags, type Grip, message as errorWords } from '../../../ui-kit/src/api'
  import { barsIn, coarse, heardShare, seekAt, steppedTo } from './media'
  import { Glyph } from '../../../chat-kit/src/api'
  import { player } from './player.svelte'
  import { fileUrl } from './urls.svelte'
  import { wordsInVoice } from '../voice'

  const { chat, message, file }: { chat: string; message: string; file: FileRef } = $props()
  let heard = $state.raw<{ words: string } | { failed: string } | null>(null)
  let hearing = $state(false)
  const sound = $derived(player.of(message, file))
  const take = () => player.take(chat, message, file)
  const playing = $derived(sound?.on ?? false)
  const at = $derived(sound?.at ?? 0)
  const seconds = $derived(sound?.length ?? file.seconds ?? 0)
  let wide = $state(0)
  const wave = $derived(
    coarse(file.wave?.length ? file.wave : Array.from({ length: WAVE_BARS }, () => 40), barsIn(wide)),
  )
  const done = $derived(heardShare(at, seconds))
  $effect(() => void fileUrl(chat, file.hash))
  $effect(() => {
    const now = sound
    if (!now?.on || now.held) return
    heldWhileShown(() => {
      const next = onceAFrame(() => follow())
      const follow = () => {
        now.look()
        next()
      }
      follow()
      return () => next.cancel()
    })
  })
  const seeks: Grip = {
    lift(down, bars) {
      const now = take()
      const was = now.at
      const move = ({ clientX }: PointerEvent) => {
        const box = bars.getBoundingClientRect()
        now.jump(seekAt(clientX, box.left, box.width) * seconds)
      }
      const drop = (to = now.at) => {
        now.jump(to)
        now.held = false
      }
      now.held = true
      move(down)
      return { move, drop: () => drop(), undone: () => drop(was) }
    },
  }
  async function transcribe() {
    if (hearing) return
    hearing = true
    heard = null
    try {
      const url = fileUrl(chat, file.hash)
      if (!url) return
      const bytes = await (await fetch(url)).arrayBuffer()
      heard = { words: await wordsInVoice(bytes) }
    } catch (error) {
      heard = { failed: errorWords(error, 'Transcribe') }
    } finally {
      hearing = false
    }
  }
</script>

<div class="voice">
  <button
    type="button"
    class="play orden-button is-round"
    aria-label={playing ? 'Pause' : 'Play'}
    onclick={() => (take().on = !playing)}
  >
    <Glyph name={playing ? 'pause' : 'play'} filled />
  </button>
  <div
    class="bars"
    bind:clientWidth={wide}
    role="slider"
    tabindex="0"
    aria-label={file.name}
    aria-valuemin={0}
    aria-valuemax={Math.round(seconds)}
    aria-valuenow={Math.round(at)}
    aria-valuetext={elapsed(at)}
    use:drags={seeks}
    onkeydown={(event) => {
      const to = steppedTo(at, seconds, event.key)
      if (to === null) return
      event.preventDefault()
      take().jump(to)
    }}
  >
    {#each wave as bar, index (index)}
      <span class="bar" class:heard={index / wave.length < done} style:height="{Math.max(12, (bar / 255) * 100)}%"
      ></span>
    {/each}
    <span class="head" class:held={sound?.held} style:left="{done * 100}%"></span>
  </div>
  <span class="time">{elapsed(playing || at > 0 ? at : seconds)}</span>
  <button type="button" class="rate orden-chip is-quiet" aria-label={`${player.rate}×`} onclick={() => player.step()}
    >{player.rate}×</button
  >
  <button
    type="button"
    class="words orden-glyph"
    class:busy={hearing}
    aria-label="Transcribe"
    aria-busy={hearing}
    disabled={hearing}
    onclick={() => void transcribe()}><Glyph name="words" /></button
  >
</div>
{#if hearing}
  <div class="heard-words loading" role="status" aria-label="Transcribing"><span></span><span></span></div>
{:else if heard && 'words' in heard}
  <p class="heard-words">{heard.words}</p>
{:else if heard}
  <p class="heard-failed" role="alert">
    <span>{heard.failed}</span>
    <button type="button" class="orden-chip" onclick={() => void transcribe()}>Retry</button>
  </p>
{/if}

<style>
  .voice {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: min(360px, 100%);
    height: 40px;
    margin-top: var(--space-1);
    padding: 0 var(--space-2) 0 var(--space-1);
    border: 1px solid var(--line);
    border-radius: 99px;
    background: var(--surface-2);
  }
  .play {
    --glyph-size: 13px;
    flex: none;
    width: 32px;
    height: 32px;
    min-height: 0;
  }
  .bars {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 24px;
    display: flex;
    align-items: center;
    gap: var(--space-half);
    touch-action: none;
  }
  .bar {
    flex: 1;
    min-width: 2px;
    border-radius: 2px;
    background: var(--line-strong);
  }
  .bar.heard {
    background: var(--accent);
  }
  .head {
    position: absolute;
    top: 50%;
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 2px var(--surface-2);
    pointer-events: none;
    transition: transform var(--dur-fast) var(--ease-spring);
  }
  .bars:hover .head,
  .bars:focus-visible .head,
  .head.held {
    transform: scale(1.25);
  }
  :global([data-touch]) .head {
    width: 16px;
    height: 16px;
    margin: -8px 0 0 -8px;
  }
  .time {
    flex: none;
    min-width: 3.2em;
    color: var(--muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .rate {
    min-height: 0;
    font-variant-numeric: tabular-nums;
  }
  .words {
    --glyph-size: 14px;
    width: 28px;
    height: 28px;
  }
  .words.busy {
    opacity: 0.5;
    animation: hearing 1s var(--ease-out) infinite alternate;
  }
  @keyframes hearing {
    to {
      opacity: 1;
    }
  }
  .heard-words {
    max-width: 360px;
    margin: var(--space-1) 0 0;
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-style: italic;
  }
  .loading {
    display: grid;
    gap: var(--space-and-half);
    padding: var(--space-1) 0;
  }
  .loading span {
    height: 10px;
    border-radius: 99px;
    background: linear-gradient(90deg, var(--surface-2) 0%, var(--surface-3) 50%, var(--surface-2) 100%);
    background-size: 200% 100%;
    animation: shimmer 1.3s linear infinite;
  }
  .loading span:last-child {
    width: 60%;
  }
  @keyframes shimmer {
    from {
      background-position: 100% 0;
    }
    to {
      background-position: -100% 0;
    }
  }
  .heard-failed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    max-width: 360px;
    margin: var(--space-1) 0 0;
    color: var(--danger-word);
    font-size: var(--text-sm);
  }
  @media (prefers-reduced-motion: reduce) {
    .head {
      transition: none;
    }
    .loading span,
    .words.busy {
      animation: none;
    }
  }
</style>
