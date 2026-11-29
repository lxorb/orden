<script lang="ts">
  import { account, type SharedItem, type SharedTreeNote } from '../../accounts/src/api'
  import { fileMark, FileMark } from '../../marks/src/api'
  import { withoutExtension } from '../../platform/src/api'
  import { joining, sharedWithYou } from '../../sharing/src/api'
  import { roving, viewport } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'

  const drawer = $derived(viewport.drawer || viewport.narrow)
  let open = $state(!(viewport.drawer || viewport.narrow))
  const current = $derived(workspace.active?.note.shared ?? null)
  const root = $derived(current ? sharedWithYou.rootOf(current) : null)
  const below = $derived(root ? sharedWithYou.below(root) : [])
  const base = $derived(root ? depthOf(sharedWithYou.trees[root.id]?.root.path ?? root.path) : 0)
  $effect(() => {
    const link = joining.link
    if (!link || !current || root?.id !== link.root) return
    const path = current === link.root ? `/join/${link.token}` : `/join/${link.token}/${current}`
    if (location.pathname !== path) history.replaceState(history.state, '', path)
  })
  function depthOf(path: string): number {
    const parts = path.split('/')
    const name = withoutExtension(parts.at(-1) ?? '')
    const heads = parts.length > 1 && (parts.at(-2) === name || /^_?index$/i.test(name))
    return parts.length - (heads ? 1 : 0)
  }
  function home() {
    if (root) for (const one of [root, ...below]) workspace.closeShared(one.id)
    joining.dismiss()
  }
  function shown() {
    if (drawer) open = false
  }
  function openRoot(item: SharedItem) {
    shown()
    void sharedWithYou.open(item)
  }
  function openNote(item: SharedItem, note: SharedTreeNote) {
    shown()
    void sharedWithYou.openBelow(item, note, (name, bytes, mime) => workspace.keepFile(name, bytes, mime))
  }
</script>

{#snippet toggle(label: string)}
  <button
    class="orden-glyph toggle"
    data-side-toggle="left"
    aria-label={label}
    title={label}
    aria-pressed={open}
    onclick={() => (open = !open)}
  >
    <svg viewBox="0 0 14 14">
      <rect x="1" y="2.5" width="12" height="9" rx="1.5" />
      <path d="M5.5 2.5v9" />
    </svg>
  </button>
{/snippet}

{#snippet back()}
  {#if account.user}
    <button class="orden-button is-quiet back" data-back-home onclick={home}>Back to my space</button>
  {/if}
{/snippet}

{#if root && below.length}
  <div class="shared-sidebar" class:open class:drawer data-shared-sidebar>
    {#if open && drawer}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="scrim" onclick={() => (open = false)}></div>
    {/if}
    <aside aria-label={root.name} inert={!open}>
      <div class="head">
        {#if open}
          {@render toggle('Hide left sidebar')}
          {@render back()}
        {/if}
      </div>
      <nav class="rows" aria-label="Shared notes" use:roving={{ current: '.is-on' }}>
        <button
          class="orden-row"
          class:is-on={current === root.id}
          aria-current={current === root.id ? 'page' : undefined}
          title={root.name}
          onclick={() => openRoot(root)}
        >
          <span class="orden-badge is-quiet" aria-hidden="true">
            <FileMark mark={fileMark(root.path)} />
          </span>
          <span class="orden-row-label" dir="auto">{root.name}</span>
        </button>
        {#each below as note (note.id)}
          <button
            class="orden-row below"
            class:is-on={current === note.id}
            aria-current={current === note.id ? 'page' : undefined}
            title={note.title}
            style:--depth={Math.max(1, depthOf(note.path) - base)}
            onclick={() => openNote(root, note)}
          >
            <span class="orden-badge is-quiet" aria-hidden="true">
              <FileMark mark={fileMark(note.path)} />
            </span>
            <span class="orden-row-label" dir="auto">{note.title}</span>
          </button>
        {/each}
      </nav>
    </aside>
    {#if !open}
      <div class="corner">
        {@render toggle('Show left sidebar')}
        {@render back()}
      </div>
    {/if}
  </div>
{:else if root && account.user}
  <div class="corner alone">{@render back()}</div>
{/if}

<style>
  .shared-sidebar {
    position: relative;
    flex: none;
    display: flex;
    min-height: 0;
    width: var(--sidebar-width);
    transition: width var(--dur-base) var(--ease-out);
  }
  .shared-sidebar:not(.open) {
    width: 0;
  }
  aside {
    flex: none;
    display: flex;
    flex-direction: column;
    width: var(--sidebar-width);
    min-height: 0;
    padding-top: var(--inset-top);
    padding-inline-start: var(--inset-left);
    border-inline-end: 1px solid var(--chrome-seam);
    background: var(--side-ground, var(--side-bar-bg-color));
    transition: transform var(--dur-base) var(--ease-out);
  }
  .shared-sidebar:not(.open) aside {
    visibility: hidden;
    transform: translateX(-100%);
    transition:
      transform var(--dur-base) var(--ease-out),
      visibility 0s var(--dur-base);
  }
  .drawer {
    width: 0;
  }
  .drawer aside {
    position: fixed;
    inset-block: 0;
    inset-inline-start: 0;
    z-index: var(--z-drawer);
    width: min(var(--sidebar-width), 85vw);
    padding-bottom: var(--inset-bottom);
    box-shadow: var(--shadow-lg);
    background:
      linear-gradient(var(--side-ground), var(--side-ground)),
      linear-gradient(var(--chrome-ground), var(--chrome-ground)), var(--bg);
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: calc(var(--z-drawer) - 1);
    background: color-mix(in srgb, var(--bg) 62%, transparent);
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--header-height);
    padding: 0 var(--space-1);
  }
  .rows {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    padding: 0 var(--space-1) var(--space-2);
  }
  .below {
    padding-inline-start: calc(var(--row-pad) + var(--depth, 1) * var(--row-indent));
  }
  .toggle {
    align-self: center;
  }
  .toggle svg {
    stroke-width: 1.2;
  }
  .corner {
    position: absolute;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    top: calc(var(--inset-top) + (var(--header-height) - var(--leave-size)) / 2);
    inset-inline-start: calc(var(--inset-left) + var(--space-1));
    z-index: var(--z-float);
  }
  .drawer .corner,
  .corner.alone {
    position: fixed;
  }
  .back {
    white-space: nowrap;
  }
  button:focus-visible {
    outline-offset: -1px;
  }
</style>
