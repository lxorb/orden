<script lang="ts">
  import { sought } from '@orden/markdown/words'
  import { segmented } from '../../ui-kit/src/api'
  import { untrack } from 'svelte'
  import { region, fly } from '../../platform/src/api'
  import { Facts, Lit } from '../../ui-controls/src/api'
  import { ordered, chat, tokens } from './chat-parts'
  import { usable, ProviderMark, ai, type Effort } from '../../ai-providers/src/api'
  import { hostHere } from './host'
  import Mark from './Mark.svelte'
  import { rise } from './motion'
  import { CARET } from './paths'
  import { EFFORT_WORDS } from './words'

  const here = hostHere()
  const open = $derived(chat.popover === 'model' && chat.host === here)
  const head = $derived(chat.head)
  const provider = $derived(chat.provider)
  const model = $derived(chat.model)
  const providers = $derived(ai.providers.filter((one) => usable(one)))
  const listed = $derived(provider ? (chat.models[provider.id] ?? []) : [])
  const levels = $derived<Effort[]>(model ? ordered(model.efforts) : ['auto'])
  const columns = $derived(levels.length <= 5 ? levels.length : Math.ceil(levels.length / 2))
  let query = $state('')
  let field = $state<HTMLElement>()
  const shown = $derived.by(() => {
    const want = sought(query.trim())
    const all = listed.length ? listed : model ? [model] : []
    return want ? all.filter((one) => sought(one.name).includes(want) || sought(one.id).includes(want)) : all
  })
  const lit = new Lit(
    () => shown,
    (one) => one.id,
  )
  const label = $derived.by((): string[] => {
    if (!head) return []
    const name = [model?.name, head.model, provider?.name].find(Boolean) ?? ''
    return head.effort === 'auto' ? [name] : [name, EFFORT_WORDS[head.effort]]
  })
  $effect(() => {
    if (!open) return
    untrack(() => {
      query = ''
      const at = shown.findIndex((one) => one.id === head?.model)
      lit.set(Math.max(0, at))
      if (provider) void chat.loadModels(provider)
    })
    requestAnimationFrame(() => field?.focus())
  })
  function pick(id: string | undefined) {
    chat.popover = null
    if (provider && id !== undefined) void chat.chooseModel(provider.id, id)
    chat.focus()
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      lit.step(event.key)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      pick(lit.row?.id)
    }
  }
</script>

<div class="picker">
  <button
    class="orden-glyph is-worded chip"
    class:on={open}
    aria-haspopup="dialog"
    aria-expanded={open}
    disabled={!head || !provider}
    title="Model and effort"
    onclick={() => (chat.popover = open ? null : 'model')}
  >
    <span class="orden-one-line" dir="auto"
      >{#if label.some(Boolean)}<Facts line parts={label} />{:else}Model{/if}</span
    >
    <Mark path={CARET} />
  </button>
  {#if open && head}
    <div
      class="pop orden-layer"
      role="dialog"
      aria-label="Model and effort"
      tabindex="-1"
      onkeydown={onKey}
      transition:fly={rise(6)}
    >
      {#if providers.length > 1}
        <div class="providers">
          {#each providers as one (one.id)}
            <button
              class="orden-chip provider"
              class:is-on={one.id === provider?.id}
              onclick={() => void chat.chooseModel(one.id, one.model)}><ProviderMark account={one} />{one.name}</button
            >
          {/each}
        </div>
      {/if}
      {#if shown.length > 6 || query}
        <input
          class="orden-field filter"
          bind:this={field}
          bind:value={query}
          placeholder="Model"
          aria-label="Model"
          oninput={() => lit.set(0)}
        />
      {:else}
        <span class="catch" tabindex="-1" bind:this={field}></span>
      {/if}
      <div class="models" role="listbox">
        {#each shown as one, index (one.id)}
          <button
            class="orden-row model"
            class:is-lit={index === lit.at}
            role="option"
            aria-selected={one.id === head.model}
            onpointermove={() => lit.set(index)}
            onclick={() => pick(one.id)}
          >
            <span class="orden-row-label">{one.name}</span>
            {#if one.window}<span class="window">{tokens(one.window, region())}</span>{/if}
            <span class="tick" aria-hidden="true">{one.id === head.model ? '✓' : ''}</span>
          </button>
        {/each}
      </div>
      {#if levels.length > 1}
        <div class="line effort">
          <span class="what">Effort</span>
          <div
            class="orden-segmented levels"
            style:grid-template-columns={`repeat(${columns}, 1fr)`}
            role="radiogroup"
            aria-label="Effort"
            use:segmented
          >
            {#each levels as level (level)}
              <button
                class="orden-one-line"
                type="button"
                role="radio"
                class:on={level === head.effort}
                aria-checked={level === head.effort}
                onclick={() => chat.setEffort(level)}>{EFFORT_WORDS[level]}</button
              >
            {/each}
          </div>
        </div>
      {/if}
      {#if model?.fast}
        <button class="line fast" onclick={() => chat.setFast()}>
          <span class="what">Fast</span>
          <span class="orden-switch" class:on={head.fast}></span>
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .picker {
    min-width: 0;
  }
  .chip {
    gap: 2px;
    min-width: 0;
    max-width: 100%;
    height: var(--row-height-sm);
    padding: 0 4px 0 var(--space-2);
    border-radius: var(--radius-sm);
    color: var(--muted-strong);
  }
  @media (hover: hover) {
    .chip:hover:not(:disabled) {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  .chip.on {
    background: var(--surface-hover);
    color: var(--text-strong);
  }
  .pop {
    position: absolute;
    inset-inline-end: var(--space-1);
    bottom: calc(100% + 6px);
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    width: max-content;
    min-width: min(17rem, calc(100cqw - 2 * var(--space-1)));
    max-width: min(22rem, calc(100cqw - 2 * var(--space-1)));
    padding: var(--space-1);
    outline: none;
  }
  .providers {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: var(--space-1) var(--space-1) 0;
  }
  .provider {
    --mark: var(--icon-sm);
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .catch {
    position: absolute;
    outline: none;
  }
  .models {
    display: flex;
    flex-direction: column;
    max-height: 15rem;
    overflow-y: auto;
  }
  .model {
    white-space: nowrap;
  }
  .model:not(.is-lit) {
    color: var(--text);
  }
  .window {
    flex: none;
    margin-inline-start: var(--space-3);
    color: var(--muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .tick {
    flex: none;
    width: 1em;
    margin-inline-start: var(--space-3);
    color: var(--accent);
    font-size: var(--text-sm);
    text-align: end;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-1);
    border: 0;
    border-top: 1px solid var(--line);
    background: none;
    color: var(--text);
    font-size: var(--text-sm);
  }
  .what {
    flex: none;
    min-width: 3.5rem;
    color: var(--muted);
    text-align: start;
  }
  .fast {
    justify-content: space-between;
  }
  .effort {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .levels {
    grid-auto-flow: row;
  }
  .levels button {
    min-width: 0;
    padding: 3px 2px;
    background: none;
    font-size: var(--text-xs);
  }
</style>
