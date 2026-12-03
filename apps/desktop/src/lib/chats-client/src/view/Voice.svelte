<script lang="ts">
  import { elapsed } from '../../../platform/src/api'
  import type { FileRef } from '@orden/chats'
  import { WAVE_BARS } from '@orden/chats/limits'
  import { message as errorWords } from '../../../ui-kit/src/api'
  import { barsIn, coarse, heardShare, seekAt, steppedTo } from './media'
  import { Glyph } from '../../../chat-kit/src/api'
  import { fileUrl } from './urls.svelte'
  import { wordsInVoice } from '../voice'

  const { chat, file }: { chat: string; file: FileRef } = $props()
  const RATES = [1, 1.5, 2] as const
  let audio = $state<HTMLAudioElement>()
  let playing = $state(false)
  let at = $state(0)
  let length = $state(0)
  let rate = $state<(typeof RATES)[number]>(1)
  let heard = $state<{ words: string } | { failed: string } | null>(null)
  let hearing = $state(false)
  let dragging = $state(false)
  let bars = $state<HTMLElement>()
  const seconds = $derived(length > 0 ? length : (file.seconds ?? 0))
  let wide = $state(0)
  const wave = $derived(
    coarse(file.wave?.length ? file.wave : Array.from({ length: WAVE_BARS }, () => 40), barsIn(wide)),
  )
  const done = $derived(heardShare(at, seconds))
  function toggle() {
    if (!audio) return
    if (playing) audio.pause()
    else void audio.play()
  }
  function jump(to: number) {
    if (!Number.isFinite(to)) return
    if (audio) audio.currentTime = to
    at = to
  }
  function seek(event: PointerEvent) {
    if (!bars) return
    const box = bars.getBoundingClientRect()
    jump(seekAt(event.clientX, box.left, box.width) * seconds)
  }
  function drag(event: PointerEvent) {
    const node = bars
    if (event.button !== 0 || !node) return
    node.setPointerCapture(event.pointerId)
    dragging = true
    seek(event)
    const move = (one: PointerEvent) => seek(one)
    node.addEventListener('pointermove', move)
    node.addEventListener(
      'lostpointercapture',
      () => {
        dragging = false
        node.removeEventListener('pointermove', move)
      },
      { once: true },
    )
  }
  function step() {
    rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1
    if (audio) audio.playbackRate = rate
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
  <button type="button" class="play" aria-label={playing ? 'Pause' : 'Play'} onclick={toggle}>
    <Glyph name={playing ? 'pause' : 'play'} filled />
  </button>
  <div
    class="bars"
    bind:this={bars}
    bind:clientWidth={wide}
    role="slider"
    tabindex="0"
    aria-label={file.name}
    aria-valuemin={0}
    aria-valuemax={Math.round(seconds)}
    aria-valuenow={Math.round(at)}
    aria-valuetext={elapsed(at)}
    onpointerdown={drag}
    onkeydown={(event) => {
      const to = steppedTo(at, seconds, event.key)
      if (to === null) return
      event.preventDefault()
      jump(to)
    }}
  >
    {#each wave as bar, index (index)}
      <span class="bar" class:heard={index / wave.length < done} style:height="{Math.max(12, (bar / 255) * 100)}%"
      ></span>
    {/each}
    <span class="head" class:gliding={playing && !dragging} class:held={dragging} style:left="{done * 100}%"></span>
  </div>
  <span class="time">{elapsed(playing || at > 0 ? at : seconds)}</span>
  <button type="button" class="rate" aria-label={`${rate}×`} onclick={step}>{rate}×</button>
  <button
    type="button"
    class="words"
    class:busy={hearing}
    aria-label="Transcribe"
    aria-busy={hearing}
    disabled={hearing}
    onclick={() => void transcribe()}><Glyph name="words" /></button
  >
  <audio
    bind:this={audio}
    src={fileUrl(chat, file.hash)}
    preload="none"
    onplay={() => (playing = true)}
    onpause={() => (playing = false)}
    onended={() => {
      playing = false
      at = 0
    }}
    ontimeupdate={() => (at = audio?.currentTime ?? 0)}
    onloadedmetadata={() => {
      const known = audio?.duration ?? 0
      if (Number.isFinite(known)) length = known
    }}
  ></audio>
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
    padding: 0 var(--space-2) 0 4px;
    border: 1px solid var(--line);
    border-radius: 99px;
    background: var(--surface-2);
  }
  .play {
    --glyph-size: 13px;
    flex: none;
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
  .play:active {
    transform: scale(0.92);
  }
  .bars {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 24px;
    display: flex;
    align-items: center;
    gap: 2px;
    touch-action: none;
    cursor: pointer;
  }
  .bar {
    flex: 1;
    min-width: 2px;
    border-radius: 2px;
    background: var(--line-strong);
    transition: background var(--dur-fast) var(--ease-out);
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
  .head.gliding {
    transition:
      left 250ms linear,
      transform var(--dur-fast) var(--ease-spring);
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
  .rate,
  .words {
    --glyph-size: 14px;
    display: grid;
    place-items: center;
    flex: none;
    height: 22px;
    padding: 0 6px;
    border: none;
    border-radius: 99px;
    background: var(--surface-3);
    color: var(--muted-strong);
    font: inherit;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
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
    gap: 6px;
    padding: 3px 0;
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
    color: var(--danger);
    font-size: var(--text-sm);
  }
  @media (prefers-reduced-motion: reduce) {
    .head,
    .head.gliding {
      transition: none;
    }
    .loading span,
    .words.busy {
      animation: none;
    }
  }
</style>
