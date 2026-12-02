<script lang="ts">
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Scan from 'lucide/dist/esm/icons/scan.mjs'
  import { account, api, type PublishedView } from '../../accounts/src/api'
  import { workspace } from '../../workspace/src/api'
  import { agoShort, copyText } from '../../ui-controls/src/api'
  import { canShareItem, syncedIds } from '../../sharing/src/api'
  import { protection } from '../../protect/src/api'
  import Icon from './Icon.svelte'
  import { NOT_PUBLISHED, publishing } from './published.svelte'

  const { path, kind }: { path: string; kind: string } = $props()
  const drawn = $derived(kind === 'canvas' || kind === 'pages')
  let root = $state<HTMLElement | null>(null)
  function view(): PublishedView | undefined {
    if (!drawn) return undefined
    const camera = workspace.tabs.find((one) => one.path === path)?.camera
    if (!camera) return undefined
    const box = root?.closest('.card')?.getBoundingClientRect()
    return {
      x: camera.x,
      y: camera.y,
      scale: camera.scale,
      width: Math.round(box?.width ?? 1200),
      height: Math.round(box?.height ?? 800),
    }
  }
  const ids = $derived(syncedIds(path))
  const may = $derived(canShareItem(path))
  const kept = $derived(protection.covering(path).length > 0)
  const published = $derived(ids ? publishing.of(ids.note) : null)
  const busy = $derived(publishing.working !== null)
  let page = $state<string | null>(null)
  let missing = $state(false)
  const dark = () => document.documentElement.dataset.theme === 'dark'
  $effect(() => {
    const here = ids
    const token = account.accountToken
    const stamp = published?.updatedAt ?? 0
    page = null
    missing = false
    if (!here || !token || stamp < 0 || kept) return
    let gone = false
    api
      .publishPreview(token, here.space, here.note, dark() ? 'dark' : 'light', published ? undefined : view())
      .then((html) => {
        if (!gone) page = html
      })
      .catch(() => {
        if (!gone) missing = true
      })
    return () => {
      gone = true
    }
  })
  const address = (url: string) => url.replace(/^https?:\/\//, '')
  function option(key: 'byline' | 'indexed', on: boolean) {
    if (ids) void publishing.publish(ids.space, ids.note, { [key]: on })
  }
</script>

<span class="anchor" bind:this={root} hidden></span>
{#if kept}
  <p class="kept">{NOT_PUBLISHED}</p>
{:else if publishing.error}
  <p class="wrong">{publishing.error}</p>
{/if}
{#if published}
  <div class="live">Published<small>{agoShort(published.publishedAt, 'en')}</small></div>
  <div class="orden-field url">
    <span class="addr">{address(published.url)}</span>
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
    {#if page}
      <iframe title="Preview" srcdoc={page} sandbox="" tabindex="-1"></iframe>
    {:else}
      <span class="quiet">{missing ? 'No preview' : ''}</span>
    {/if}
  </div>
{/if}
{#if published}
  <div class="option">
    <span class="name">Show my name</span>
    <button
      class="toggle"
      type="button"
      role="switch"
      aria-checked={published.options.byline}
      aria-label="Show my name"
      disabled={busy || !may}
      onclick={() => option('byline', !published.options.byline)}
      ><span class="orden-switch" class:on={published.options.byline} aria-hidden="true"></span></button
    >
  </div>
  <div class="option">
    <span class="name">Search engines can find it</span>
    <button
      class="toggle"
      type="button"
      role="switch"
      aria-checked={published.options.indexed}
      aria-label="Search engines can find it"
      disabled={busy || !may}
      onclick={() => option('indexed', !published.options.indexed)}
      ><span class="orden-switch" class:on={published.options.indexed} aria-hidden="true"></span></button
    >
  </div>
  <div class="foot">
    {#if drawn}
      <button
        class="orden-button is-quiet is-soft unpublish"
        type="button"
        disabled={busy || !may}
        onclick={() => ids && void publishing.publish(ids.space, ids.note, undefined, view())}
      >
        <Icon icon={Scan} />Use this view
      </button>
    {/if}
    <button
      class="orden-button is-quiet is-soft unpublish"
      type="button"
      disabled={busy || !may}
      onclick={() => ids && void publishing.unpublish(ids.space, ids.note)}
    >
      Unpublish
    </button>
  </div>
{:else if !kept}
  <button
    class="orden-button publish"
    type="button"
    disabled={busy || !may || !ids}
    onclick={() => ids && void publishing.publish(ids.space, ids.note, undefined, view())}
  >
    <Icon icon={Globe} />Publish
  </button>
{/if}

<style>
  .wrong {
    margin: 0 0 var(--space-2);
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .kept {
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
  .quiet {
    color: var(--muted);
    font-size: var(--text-sm);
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
  .toggle {
    display: inline-flex;
    padding: 0;
    border: none;
    background: none;
    cursor: default;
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
