<script lang="ts">
  import { dropOver, Cross } from '../../ui-kit/src/api'
  import { cubicOut } from 'svelte/easing'
  import { flip } from 'svelte/animate'
  import { dur, fly } from '../../platform/src/api'
  import { chat } from './chat-parts'
  import EditMessage from './EditMessage.svelte'

  const queue = $derived(chat.queue)
  const many = $derived(queue.length > 1)
  const heading = $derived.by(() => {
    const what = many ? `${queue.length} queued` : 'Queued'
    if (chat.holding && !chat.busy) return `${what}, sends when you save`
    if (!chat.busy) return what
    return many ? `${what}, sent in order after this reply` : `${what}, sends after this reply`
  })
  let dragging = $state<number | null>(null)
  let over = $state<number | null>(null)
  function onDrop(event: DragEvent, to: number) {
    event.preventDefault()
    if (dragging !== null && dragging !== to) chat.moveQueued(dragging, to)
    dragging = null
    over = null
  }
  const EDIT = 'M8.7 2.3l2 2-6 6-2.6.6.6-2.6z'
  const NOW = 'M6.5 10.6V2.6M3.2 5.9l3.3-3.3 3.3 3.3'
</script>

{#snippet tool(label: string, run: () => void, path: string)}
  <button class="orden-glyph tool" title={label} aria-label={label} onclick={run}>
    <svg viewBox="0 0 13 13"><path d={path} /></svg>
  </button>
{/snippet}

{#if queue.length}
  <section class="waiting" aria-label="Queued messages" transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}>
    <p class="heading">
      <svg viewBox="0 0 13 13" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.6" /><path d="M6.5 4v2.7l1.7 1" /></svg
      >
      <span>{heading}</span>
    </p>
    <ol>
      {#each queue as one, index (one.id)}
        {@const editing = chat.holding === one.id}
        <li
          class="queued"
          class:editing
          class:dragging={dragging === index}
          class:over={over === index && dragging !== null && dragging !== index}
          draggable={many && !editing}
          ondragstart={() => (dragging = index)}
          ondragend={() => ((dragging = null), (over = null))}
          use:dropOver={(event) => {
            event.preventDefault()
            over = index
          }}
          ondrop={(event) => onDrop(event, index)}
          animate:flip={{ duration: dur(150) }}
          transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}
        >
          {#if one.chips.length}
            <div class="went">
              {#each one.chips as chip (chip.id)}
                <span>{chip.label}</span>
              {/each}
            </div>
          {/if}
          {#if editing}
            <EditMessage
              text={one.text}
              label="Save"
              onsend={(text: string) => chat.changeQueued(one.id, text)}
              oncancel={() => chat.letQueuedGo()}
            />
          {:else}
            <div class="held">
              <button class="bubble" dir="auto" title="Edit" onclick={() => chat.holdQueued(one.id)}>
                <span class="words">{one.text}</span>
              </button>
              <span class="tools">
                {#if chat.canSteer}
                  <button
                    class="orden-glyph tool"
                    title="Send now, into the running answer"
                    aria-label="Send into the running answer"
                    onclick={() => chat.steerQueued(one.id)}
                  >
                    <svg viewBox="0 0 13 13"><path d={NOW} /></svg>
                  </button>
                {/if}
                {@render tool('Edit', () => chat.holdQueued(one.id), EDIT)}
                <button
                  class="orden-glyph tool"
                  title="Remove"
                  aria-label="Remove"
                  onclick={() => chat.unqueue(one.id)}
                >
                  <Cross />
                </button>
              </span>
            </div>
          {/if}
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  .waiting {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-2);
    min-width: 0;
  }
  .heading {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .heading svg {
    flex: none;
    width: 13px;
    height: 13px;
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  ol {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-2);
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .queued {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    width: 100%;
    min-width: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .queued.editing {
    align-items: stretch;
  }
  .queued[draggable='true'] .bubble {
    cursor: grab;
  }
  .queued.dragging {
    opacity: 0.4;
  }
  .queued.over .bubble {
    border-color: var(--accent);
    border-style: solid;
  }
  .held {
    position: relative;
    max-width: min(70%, 36rem);
    min-width: 0;
  }
  .bubble {
    display: block;
    max-width: 100%;
    margin: 0;
    padding: calc(var(--space-2) - 1px) calc(var(--space-3) - 1px);
    border: 1px dashed color-mix(in srgb, var(--text) 30%, transparent);
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    line-height: 1.5;
    text-align: start;
    cursor: text;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .bubble:hover {
      border-color: color-mix(in srgb, var(--text) 50%, transparent);
      background: var(--ink-wash);
    }
  }
  .words {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 6;
    line-clamp: 6;
    overflow: hidden;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .went {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 4px;
    max-width: 85%;
  }
  .went span {
    max-width: 100%;
    padding: 1px var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tools {
    position: absolute;
    top: 50%;
    inset-inline-end: 100%;
    display: flex;
    padding-inline-end: 2px;
    translate: 0 -50%;
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .queued:hover .tools,
  .tools:focus-within {
    opacity: 1;
  }
  :global([data-touch]) .tools {
    position: static;
    justify-content: flex-end;
    padding: 2px 0 0;
    translate: none;
    opacity: 1;
  }
  .tool {
    width: var(--row-height-sm);
    height: var(--row-height-sm);
  }
  .tool svg {
    stroke-width: 1.3;
  }
  :global([data-touch]) .bubble {
    font-size: var(--text-base);
  }
</style>
