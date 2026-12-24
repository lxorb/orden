<script lang="ts">
  import { untrack } from 'svelte'
  import { FileMark, SpaceMark } from '../../marks/src/api'
  import { prompt, rank, selectAll } from '../../ui-kit/src/api'
  import { ListView, measuredRow, offsetOf, type Rows, windowFor } from '../../windows/src/api'
  import { TickBox } from '../../ui-controls/src/api'
  import { isDesktop, platform } from '../../platform/src/api'
  import Asking from './Asking.svelte'

  const MOST_SHOWN = 8
  const OVERSCAN = 6
  const LEAST = 32
  let cursor = $state(0)
  const matches = $derived(
    prompt.mode === 'find' ? rank(prompt.value.trim(), prompt.options, (option) => option.label) : [],
  )
  let list = $state<HTMLUListElement>()
  const where = new ListView()
  const height = $derived(where.row || LEAST)
  const rows = $derived<Rows>({
    count: matches.length,
    height,
    top: where.top,
    room: where.room,
    overscan: OVERSCAN,
    pinned: [cursor],
  })
  const view = $derived(windowFor(rows))
  const drawn = $derived.by(() => {
    const { first, last, pinned } = view
    const near = Array.from({ length: last - first + 1 }, (_, one) => first + one)
    return [...pinned, ...near]
      .sort((one, other) => one - other)
      .flatMap((at) => {
        const option = matches[at]
        return option ? [{ at, option, away: at < first || at > last }] : []
      })
  })
  $effect(() => list && where.follow(list, (one) => measuredRow(one, LEAST)))
  function reach(index: number) {
    const box = where.box
    if (!box) return
    const top = offsetOf(index, rows) + (box.scrollTop - where.top)
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + height > box.scrollTop + box.clientHeight) box.scrollTop = top + height - box.clientHeight
    where.refresh()
  }
  const follows = (_value: unknown) => undefined
  $effect(() => {
    follows(matches)
    cursor = 0
    untrack(() => {
      if (where.box) where.box.scrollTop = 0
    })
  })
  function onFindKey(event: KeyboardEvent) {
    const count = Math.max(matches.length, 1)
    const page = MOST_SHOWN - 1
    const moves: Record<string, number> = {
      ArrowDown: (cursor + 1) % count,
      ArrowUp: (cursor - 1 + count) % count,
      PageDown: Math.min(cursor + page, count - 1),
      PageUp: Math.max(cursor - page, 0),
    }
    const to = moves[event.key]
    if (to === undefined) return
    event.preventDefault()
    cursor = to
    reach(to)
  }
  const mac = isDesktop && platform() === 'macos'
  const answers = $derived(
    mac ? [false, true].flatMap((last) => prompt.options.filter((one) => !!one.primary === last)) : prompt.options,
  )
  function submit(event: SubmitEvent) {
    event.preventDefault()
    if (prompt.mode !== 'find') return prompt.submit()
    const chosen = matches[cursor]
    if (chosen) prompt.pick(chosen.id)
  }
</script>

<Asking open={prompt.open} label={prompt.title} onclose={() => prompt.dismiss()}>
  <p class="title">{prompt.title}</p>
  <form class:orden-ask={prompt.mode === 'text'} onsubmit={submit}>
    {#if prompt.mode === 'text'}
      <input
        bind:value={prompt.value}
        placeholder={prompt.placeholder}
        aria-label={prompt.title}
        spellcheck="false"
        use:selectAll
      />
    {:else if prompt.mode === 'find'}
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:value={prompt.value}
        placeholder={prompt.placeholder}
        aria-label={prompt.title}
        spellcheck="false"
        onkeydown={onFindKey}
        autofocus
      />

      {#if matches.length}
        <div class="found-box" style:max-height="{MOST_SHOWN * height}px">
          <ul class="found" bind:this={list}>
            <li class="gap" style:height="{view.above}px" aria-hidden="true"></li>
            {#each drawn as { at: index, option, away } (option.id)}
              <li data-row={index} class:away style:top={away ? `${offsetOf(index, rows)}px` : undefined}>
                <button
                  type="button"
                  class="found-row"
                  class:at={index === cursor}
                  onmousemove={() => (cursor = index)}
                  onclick={() => prompt.pick(option.id)}
                >
                  {#if option.space}
                    <span class="space"><SpaceMark {...option.space} /></span>
                  {:else if option.picture}
                    <img class="picture" src={option.picture} alt="" draggable="false" decoding="async" />
                  {:else if option.mark}
                    <FileMark mark={option.mark} path={option.id} />
                  {/if}
                  <span class="found-label">{option.label}</span>
                </button>
              </li>
            {/each}
            <li class="gap" style:height="{view.below}px" aria-hidden="true"></li>
          </ul>
        </div>
      {:else}
        <p class="detail">Nothing found</p>
      {/if}
    {:else if prompt.detail}
      <p class="detail">{prompt.detail}</p>
    {/if}

    <div class="row">
      {#if prompt.tick}
        <TickBox label={prompt.tick} checked={prompt.ticked} onchange={(on: boolean) => (prompt.ticked = on)} />
      {/if}
      {#if prompt.mode === 'choose'}
        {#each answers as option (option.id)}
          <button
            type="button"
            class="orden-button"
            class:is-danger={option.danger}
            class:is-quiet={!option.primary && !option.danger}
            data-lands={option.lands || (prompt.tick && option.primary) ? '' : undefined}
            onclick={() => prompt.pick(option.id)}
          >
            {option.label}
          </button>
        {/each}
      {:else}
        <button type="button" class="orden-button is-quiet" onclick={() => prompt.dismiss()}>Cancel</button>
        {#if prompt.mode !== 'find'}
          <button
            type="submit"
            class="orden-button"
            class:is-danger={prompt.danger}
            disabled={prompt.mode === 'text' && !prompt.value.trim()}
            data-lands={prompt.mode === 'confirm' && prompt.lands ? '' : undefined}
          >
            {prompt.confirmLabel}
          </button>
        {/if}
      {/if}
    </div>
  </form>
</Asking>

<style>
  .title {
    margin-bottom: var(--space-4);
  }
  .found-box {
    margin: calc(var(--space-4) * -1 + var(--space-1)) 0 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .found {
    position: relative;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .found .away {
    position: absolute;
    left: 0;
    right: 0;
  }
  .found-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--row-gap);
    padding: 6px 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    text-align: start;
    cursor: default;
    transition:
      background var(--dur-instant) var(--ease-out),
      color var(--dur-instant) var(--ease-out);
  }
  .space {
    display: grid;
    place-items: center;
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--muted);
  }
  .picture {
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    object-fit: contain;
  }
  .found-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .found-row.at {
    background: var(--accent-soft);
    color: var(--text-strong);
  }
  :global([data-touch]) input,
  :global([data-touch]) .found-row {
    min-height: var(--touch-row);
    padding: 0 var(--touch-pad);
  }
  :global([data-touch]) .detail {
    font-size: var(--text-base);
  }
</style>
