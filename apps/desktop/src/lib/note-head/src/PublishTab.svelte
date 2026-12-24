<script lang="ts">
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Scan from 'lucide/dist/esm/icons/scan.mjs'
  import { account, api, type PublishedView, type PublishOptions } from '../../accounts/src/api'
  import { workspace } from '../../workspace/src/api'
  import { agoShort, copyText, Switch } from '../../ui-controls/src/api'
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
  const kept = $derived(protection.covering(path).length > 0)
  const { published, working, error } = $derived(publishing.of(ids?.note))
  const still = $derived(working || !ids || !canShareItem(path))
  let page = $state.raw<Promise<string> | null>(null)
  $effect(() => {
    const { me } = account
    const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
    const camera = published ? undefined : view()
    page = ids && me && !kept ? api.publishPreview(me, ids.space, ids.note, theme, camera) : null
  })
  const publish = (options?: Partial<PublishOptions>, camera?: PublishedView) =>
    ids && void publishing.publish(ids, options, camera)
  const OPTIONS = [
    ['byline', 'Show my name'],
    ['indexed', 'Search engines can find it'],
  ] as const
</script>

<span class="anchor" bind:this={root} hidden></span>
{#if kept}
  <p class="kept">{NOT_PUBLISHED}</p>
{:else if error}
  <p class="wrong">{error}</p>
{/if}
{#if published}
  <div class="live">Published<small>{agoShort(published.publishedAt, 'en')}</small></div>
  <div class="orden-field url">
    <span class="addr">{published.url.replace(/^https?:\/\//, '')}</span>
    <button
      class="icon"
      type="button"
      title="Copy link"
      aria-label="Copy link"
      onclick={() => void copyText(published.url)}
    >
      <Icon icon={Copy} />
    </button>
    <a class="icon" href={published.url} target="_blank" rel="noopener" title="Open" aria-label="Open">
      <Icon icon={ExternalLink} />
    </a>
  </div>
{/if}
{#if !kept}
  <div class="preview" class:small={!!published}>
    {#await page then html}
      {#if html}<iframe title="Preview" srcdoc={html} sandbox="" tabindex="-1"></iframe>{/if}
    {:catch}
      <span class="quiet">No preview</span>
    {/await}
  </div>
{/if}
{#if published}
  {#each OPTIONS as [key, label] (key)}
    <div class="option">
      <span class="name">{label}</span>
      <Switch on={published.options[key]} {label} disabled={still} onchange={(on: boolean) => publish({ [key]: on })} />
    </div>
  {/each}
  <div class="foot">
    {#if drawn}
      <button
        class="orden-button is-quiet is-soft unpublish"
        type="button"
        disabled={still}
        onclick={() => publish(undefined, view())}
      >
        <Icon icon={Scan} />Use this view
      </button>
    {/if}
    <button
      class="orden-button is-quiet is-soft unpublish"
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
  .kept,
  .quiet {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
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
    padding: 3px 3px 3px var(--space-3);
    margin-bottom: var(--space-3);
  }
  .addr {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-strong);
    font-size: var(--text-sm);
  }
  .icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 26px;
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted-strong);
    cursor: default;
  }
  @media (hover: hover) {
    .icon:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  .preview {
    position: relative;
    display: grid;
    place-items: center;
    height: 218px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--bg);
  }
  .preview.small {
    height: 150px;
  }
  iframe {
    position: absolute;
    inset: 0 auto auto 0;
    width: 200%;
    height: 200%;
    border: 0;
    transform: scale(0.5);
    transform-origin: top left;
    pointer-events: none;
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
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--line);
  }
  .unpublish {
    min-height: 30px;
    padding: 0 14px;
    font-size: var(--text-sm);
  }
  .publish {
    width: 100%;
    margin-top: var(--space-3);
  }
</style>
