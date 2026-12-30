<script lang="ts">
  import { untrack } from 'svelte'
  import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Scan from 'lucide/dist/esm/icons/scan.mjs'
  import type { PublishedView, PublishOptions } from '../../accounts/src/api'
  import { workspace } from '../../workspace/src/api'
  import { agoShort, CopyButton, Switch } from '../../ui-controls/src/api'
  import { canShareItem, syncedIds } from '../../sharing/src/api'
  import { protection } from '../../protect/src/api'
  import Icon from './Icon.svelte'
  import { NOT_PUBLISHED, publishing } from './published.svelte'

  const { path, kind }: { path: string; kind: string } = $props()
  const drawn = $derived(kind === 'canvas' || kind === 'pages')
  let root = $state<HTMLElement | null>(null)
  function view(): PublishedView | undefined {
    const camera = drawn ? workspace.tabs.find((one) => one.path === path)?.camera : undefined
    if (!camera) return undefined
    const { x, y, scale } = camera
    const { width, height } = root?.closest('.card')?.getBoundingClientRect() ?? { width: 1200, height: 800 }
    return { x, y, scale, width: Math.round(width), height: Math.round(height) }
  }
  const ids = $derived(syncedIds(path))
  const note = $derived(ids?.note)
  $effect(() => {
    if (note) untrack(() => ids && void publishing.lookAgain(ids))
  })
  const kept = $derived(protection.covering(path).length > 0)
  const { published, working, error } = $derived(publishing.of(ids?.note))
  const still = $derived(working || !ids || !canShareItem(path))
  const publish = (options?: Partial<PublishOptions>, camera?: PublishedView) =>
    ids && void publishing.publish(ids, options, camera)
  const OPTIONS = [
    ['byline', 'Show my name'],
    ['indexed', 'Search engines can find it'],
  ] as const
</script>

<span class="anchor" bind:this={root} hidden></span>
{#if kept}
  <p class="orden-quiet">{NOT_PUBLISHED}</p>
{:else if error}
  <p class="wrong">{error}</p>
{/if}
{#if published}
  <div class="live">Published<small>{agoShort(published.publishedAt, 'en')}</small></div>
  <div class="orden-field url">
    <span class="addr orden-one-line">{published.url.replace(/^https?:\/\//, '')}</span>
    <CopyButton label="Copy link" copy={published.url} short />
    <a class="orden-glyph icon" href={published.url} target="_blank" rel="noopener" title="Open" aria-label="Open">
      <Icon icon={ExternalLink} />
    </a>
  </div>
{/if}
{#if !kept}
  <div class="page" aria-hidden="true">
    <div class="window">
      <div class="bar"><i></i><i></i><i></i><i class="address"></i></div>
      <div class="words">
        <i class="title"></i><i></i><i></i><i></i><i class="short"></i><i class="picture"></i>
      </div>
    </div>
  </div>
{/if}
{#if published}
  {#each OPTIONS as [key, label] (key)}
    <div class="option">
      <span class="name">{label}</span>
      <Switch on={published.options[key]} {label} disabled={still} onchange={(on: boolean) => publish({ [key]: on })} />
    </div>
  {/each}
  <div class="foot orden-acts">
    {#if drawn}
      <button
        class="orden-button is-soft unpublish"
        type="button"
        disabled={still}
        onclick={() => publish(undefined, view())}
      >
        <Icon icon={Scan} />Use this view
      </button>
    {/if}
    <button
      class="orden-button is-soft unpublish"
      type="button"
      disabled={still}
      onclick={() => ids && void publishing.unpublish(ids)}
    >
      Unpublish
    </button>
  </div>
{:else if !kept}
  <button class="orden-button publish" type="button" disabled={still} onclick={() => publish(undefined, view())}>
    <Icon icon={Globe} />Publish
  </button>
{/if}

<style>
  .live {
    display: flex;
    align-items: center;
    margin: 0 0 var(--space-2);
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .live small {
    margin-inline-start: auto;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-row);
  }
  .url {
    gap: var(--space-1);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
    margin-bottom: var(--space-3);
  }
  .addr {
    flex: 1;
    color: var(--text-strong);
    font-size: var(--text-sm);
  }
  .icon {
    width: 28px;
    height: 26px;
    color: var(--muted-strong);
  }
  .page {
    height: 148px;
    margin-bottom: var(--space-3);
    overflow: hidden;
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .window {
    width: 240px;
    height: 100%;
    margin: var(--space-4) auto 0;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--bg);
  }
  .page i {
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--line-strong);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    height: 24px;
    padding: 0 var(--space-3);
    border-bottom: 1px solid var(--line-strong);
  }
  .bar i {
    width: 5px;
  }
  .bar .address {
    width: 144px;
    height: 12px;
    margin-inline-start: var(--space-2);
    background: var(--surface-2);
  }
  .words {
    display: grid;
    grid-template-columns: 1fr 66px;
    gap: var(--space-3) var(--space-5);
    padding: var(--space-4) var(--space-5);
  }
  .words .title {
    background: var(--muted);
  }
  .words .short {
    width: 60%;
  }
  .words .picture {
    grid-area: 1 / 2 / span 5;
    height: auto;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
  }
  .option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 40px;
  }
  .option .name {
    flex: 1;
    color: var(--text-strong);
    font-size: var(--text-row);
  }
  .foot {
    margin-top: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--line);
  }
  .unpublish {
    min-height: 30px;
    padding: 0 var(--space-3);
    font-size: var(--text-sm);
  }
  .publish {
    width: 100%;
  }
</style>
