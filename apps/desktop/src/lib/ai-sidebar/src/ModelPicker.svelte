<script lang="ts">
  import { Facts, Lit, segmented } from '../../ui-kit/src/api'
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { region, dur, fly } from '../../platform/src/api'
  import { ordered, chat, tokens } from './chat-parts'
  import { usable, ProviderMark, ai, type Effort, type ModelInfo } from '../../ai-providers/src/api'
  import { keeping, policySource } from '../../opencode-client/src/api'
  import { hostHere } from './host'
  import { effortWord } from './words'
  import { opencodeOn } from '../../gates/src/api'

  const here = hostHere()
  const open = $derived(chat.popover === 'model' && chat.host === here)
  const head = $derived(chat.head)
  const provider = $derived(chat.provider)
  const model = $derived(chat.model)
  const providers = $derived(ai.providers.filter((one) => usable(one)))
  const listed = $derived(
    (provider ? (chat.models[provider.id] ?? []) : []).filter(
      (one) => !one.keeps || keeping.shown || one.id === head?.model,
    ),
  )
  const openCode = $derived(opencodeOn())
  const prefixOf = (id: string) => id.slice(0, Math.max(0, id.indexOf('/')))
  const groups = $derived(openCode ? [...new Set(listed.map((one) => prefixOf(one.id)).filter(Boolean))] : [])
  const said = (one: ModelInfo): string => `${one.keeps ?? ''} ${policySource}.`
  let asking = $state.raw<ModelInfo | null>(null)
  let agree = $state<HTMLElement>()
  let named = $state<Record<string, string>>({})
  let chosen = $state<string | null>(null)
  const own = $derived(head ? prefixOf(head.model) : '')
  const group = $derived(chosen ?? (own !== '' ? own : (groups[0] ?? '')))
  const list = $derived(openCode && group ? listed.filter((one) => prefixOf(one.id) === group) : listed)
  async function nameGroups() {
    const { opencode } = await import('../../opencode-client/src/api')
    const given = await opencode.providers().catch(() => null)
    if (given) named = Object.fromEntries(given.all.map((one) => [one.id, one.name]))
  }
  const levels = $derived<Effort[]>(model ? ordered(model.efforts) : ['auto'])
  const columns = $derived(levels.length <= 5 ? levels.length : Math.ceil(levels.length / 2))
  let query = $state('')
  let field = $state<HTMLElement>()
  const shown = $derived.by(() => {
    const want = query.trim().toLowerCase()
    const all = list.length ? list : model ? [model] : []
    const found = want
      ? all.filter((one) => one.name.toLowerCase().includes(want) || one.id.toLowerCase().includes(want))
      : all
    return [...found.filter((one) => !one.keeps), ...found.filter((one) => one.keeps)]
  })
  const lit = new Lit(
    () => shown,
    (one) => one.id,
  )
  const firstKept = $derived(shown.findIndex((one) => one.keeps))
  const label = $derived.by((): string[] => {
    if (!head) return []
    const name = [model?.name, head.model, provider?.name].find(Boolean) ?? ''
    return head.effort === 'auto' ? [name] : [name, effortWord(head.effort)]
  })
  $effect(() => {
    if (!open) return
    untrack(() => {
      query = ''
      lit.set(
        Math.max(
          0,
          shown.findIndex((one) => one.id === head?.model),
        ),
      )
      if (provider) void chat.loadModels(provider)
      chosen = null
      if (openCode) void nameGroups()
    })
    requestAnimationFrame(() => field?.focus())
  })
  function pick(id: string | undefined) {
    const info = shown.find((one) => one.id === id)
    if (info?.keeps && info.id !== head?.model && !keeping.seen.includes(info.id)) {
      asking = info
      chat.popover = null
      requestAnimationFrame(() => agree?.focus())
      return
    }
    if (provider && id !== undefined) void chat.chooseModel(provider.id, id)
    close()
  }
  function agreed() {
    const info = asking
    asking = null
    if (!info || !provider) return
    keeping.saw(info.id)
    void chat.chooseModel(provider.id, info.id)
    chat.focus()
  }
  function another() {
    asking = null
    chat.popover = 'model'
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      lit.step(event.key)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      pick(lit.row?.id)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }
  function close() {
    chat.popover = null
    chat.focus()
  }
</script>

<div class="picker">
  <button
    class="chip"
    class:on={open}
    aria-haspopup="dialog"
    aria-expanded={open}
    disabled={!head || !provider}
    title="Model and effort"
    onclick={() => (chat.popover = open ? null : 'model')}
  >
    {#if model?.keeps}<span class="kept" title={said(model)}>{@render eye()}</span>{/if}
    <span dir="auto"
      >{#if label.some(Boolean)}<Facts line parts={label} />{:else}Model{/if}</span
    >
    <svg viewBox="0 0 13 13"><path d="M3.8 5.2l2.7 2.7 2.7-2.7" /></svg>
  </button>
  {#if open && head}
    <div
      class="pop orden-layer"
      role="dialog"
      aria-label="Model and effort"
      tabindex="-1"
      onkeydown={onKey}
      transition:fly={{ y: 6, duration: dur(150), easing: cubicOut }}
    >
      {#if openCode && groups.length > 1}
        <div class="providers">
          {#each groups as one (one)}
            <button
              class="orden-chip provider"
              class:is-on={one === group}
              onclick={() => {
                chosen = one
                lit.set(0)
              }}>{named[one] ?? one}</button
            >
          {/each}
        </div>
      {:else if !openCode && providers.length > 1}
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
          {#if index === firstKept}<div class="kept-line" role="presentation">May keep or train on your data</div>{/if}
          <button
            class="orden-row model"
            class:lit={index === lit.at}
            role="option"
            aria-selected={one.id === head.model}
            onpointermove={() => lit.set(index)}
            onclick={() => pick(one.id)}
            title={one.keeps ? said(one) : undefined}
          >
            {#if one.keeps}<span class="kept">{@render eye()}</span>{/if}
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
                type="button"
                class:on={level === head.effort}
                aria-pressed={level === head.effort}
                onclick={() => chat.setEffort(level)}>{effortWord(level)}</button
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
  {#if asking}
    <div
      class="notice orden-layer"
      role="alertdialog"
      aria-label="{asking.name} may keep what you send"
      tabindex="-1"
      onkeydown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        asking = null
        chat.focus()
      }}
      transition:fly={{ y: 6, duration: dur(150), easing: cubicOut }}
    >
      <span class="kept">{@render eye()}</span>
      <div class="words">
        <strong>{asking.name} may keep what you send</strong>
        <span>{asking.keeps} Leave private notes, passwords and keys out of chats with it.</span>
        <span class="source">{policySource}</span>
        <div class="choices">
          <button class="orden-button" bind:this={agree} onclick={agreed}>Got it</button>
          <button class="orden-button is-quiet" onclick={another}>Pick another model</button>
        </div>
      </div>
    </div>
  {/if}
</div>

{#snippet eye()}
  <svg class="eye" viewBox="0 0 24 24" aria-hidden="true"
    ><path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" /><circle
      cx="12"
      cy="12"
      r="3"
    /></svg
  >
{/snippet}

<style>
  .picker {
    position: static;
    min-width: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    max-width: 100%;
    height: var(--row-height-sm);
    padding: 0 4px 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .chip span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chip svg {
    flex: none;
    width: 11px;
    height: 11px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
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
    color: var(--text);
    white-space: nowrap;
  }
  .model.lit {
    background: var(--surface-hover);
    color: var(--item-hover-text-color);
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
  .kept {
    display: inline-flex;
    flex: none;
    color: var(--muted);
  }
  .eye {
    width: 13px;
    height: 13px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .kept-line {
    margin: var(--space-1) var(--space-2) 2px;
    padding-top: var(--space-2);
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: 500;
  }
  .notice {
    position: absolute;
    inset-inline: 0;
    bottom: calc(100% + 8px);
    z-index: var(--z-popover);
    display: flex;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    outline: none;
  }
  .notice .eye {
    width: 15px;
    height: 15px;
    margin-top: 2px;
  }
  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    color: var(--text);
    font-size: var(--text-sm);
    line-height: 1.45;
  }
  .words strong {
    color: var(--text-strong);
    font-weight: 600;
  }
  .source {
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: var(--space-1);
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
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    cursor: default;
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
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border: 0;
    background: none;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    cursor: default;
  }
  .levels button.on {
    color: var(--text-strong);
  }
</style>
