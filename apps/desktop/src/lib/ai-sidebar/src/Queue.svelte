<script lang="ts">
  import { showLarge } from '@orden/contracts'
  import { dropOver, Cross } from '../../ui-kit/src/api'
  import { Attached } from '../../chat-kit/src/api'
  import { flip } from 'svelte/animate'
  import { dur, fly } from '../../platform/src/api'
  import { shownPath } from '@orden/markdown/shown'
  import { chat, type Mention } from './chat-parts'
  import { pictureSrc } from './enlarge'
  import EditMessage from './EditMessage.svelte'
  import Held from './Held.svelte'
  import Mark from './Mark.svelte'
  import { rise } from './motion'
  import { EDIT, SEND } from './paths'
  import Tool from './Tool.svelte'

  const queue = $derived(chat.queue)
  const many = $derived(queue.length > 1)
  const heading = $derived.by(() => {
    const what = many ? `${queue.length} queued` : 'Queued'
    if (chat.holding && !chat.busy) return `${what}, sends when you save`
    if (!chat.busy) return what
    return many ? `${what}, sent in order after this reply` : `${what}, sends after this reply`
  })
  let dragging = $state<string | null>(null)
  let over = $state<number | null>(null)
  function onDrop(event: DragEvent, to: number) {
    event.preventDefault()
    const from = queue.findIndex((one) => one.id === dragging)
    if (from !== -1 && from !== to) chat.moveQueued(from, to)
    dragging = null
    over = null
  }
  const attachedChip = ({ label, image }: Mention) => ({
    label: shownPath(label),
    src: image ? pictureSrc(image) : null,
  })
</script>

{#snippet tools(one: (typeof queue)[number])}
  <span class="tools">
    {#if chat.canSteer && one.text && !one.chips.length}
      <Tool
        label="Send into the running answer"
        title="Send now, into the running answer"
        path={SEND}
        onpress={() => chat.steerQueued(one.id)}
      />
    {/if}
    <Tool label="Edit" path={EDIT} onpress={() => chat.holdQueued(one.id)} />
    <Tool label="Remove" onpress={() => chat.unqueue(one.id)}><Cross /></Tool>
  </span>
{/snippet}

{#if queue.length}
  <section class="waiting" aria-label="Queued messages" transition:fly={rise()}>
    <p class="heading">
      <Mark path="M1.9 6.5a4.6 4.6 0 1 0 9.2 0 4.6 4.6 0 1 0-9.2 0M6.5 4v2.7l1.7 1" size="13px" weight={1.3} />
      <span>{heading}</span>
    </p>
    <ol>
      {#each queue as one, index (one.id)}
        {@const editing = chat.holding?.id === one.id ? chat.holding : null}
        <li
          class="queued"
          class:editing
          class:dragging={dragging === one.id}
          class:over={over === index && dragging !== null && dragging !== one.id}
          draggable={many && !editing}
          ondragstart={() => (dragging = one.id)}
          ondragend={() => ((dragging = null), (over = null))}
          use:dropOver={(event) => {
            event.preventDefault()
            over = index
          }}
          ondrop={(event) => onDrop(event, index)}
          animate:flip={{ duration: dur(150) }}
          transition:fly={rise()}
        >
          {#if one.chips.length}
            <Held bare>
              <Attached mine items={one.chips.map(attachedChip)} onopen={showLarge} />
              {#if !one.text && !editing}{@render tools(one)}{/if}
            </Held>
          {/if}
          {#if editing}
            <EditMessage
              text={editing.text}
              label="Save"
              ontype={(text: string) => chat.queuedEdit.type(chat.head?.id ?? '', text)}
              onsend={(text: string) => chat.changeQueued(one.id, text)}
              oncancel={() => chat.letQueuedGo()}
            />
          {:else if one.text}
            <Held>
              <button class="bubble" dir="auto" title="Edit" onclick={() => chat.holdQueued(one.id)}>
                <span class="words">{one.text}</span>
              </button>
              {@render tools(one)}
            </Held>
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
    font-size: var(--text-sm);
  }
  .heading > :global(svg) {
    color: var(--accent);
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
  .bubble {
    display: block;
    max-width: 100%;
    margin: 0;
    padding: calc(var(--space-2) - 1px) calc(var(--space-3) - 1px);
    border: 1px dashed color-mix(in srgb, var(--text) 30%, transparent);
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text);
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
  :global([data-touch]) .queued .tools {
    position: static;
    justify-content: flex-end;
    padding: 2px 0 0;
    translate: none;
  }
  :global([data-touch]) .bubble {
    font-size: var(--text-base);
  }
</style>
