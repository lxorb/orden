<script lang="ts">
  import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
  import type { SharedItem } from '../../accounts/src/api'
  import { fileMark } from '../../marks/src/api'
  import { FileMark } from '../../marks/src/api'
  import { arrive, letGo, LIST_STEP, longPress, menu, roving, SharedMark } from '../../ui-kit/src/api'
  import RowMore from './RowMore.svelte'
  import { newSpace, spaceMenu } from './api'
  import SpaceList from './SpaceList.svelte'
  import { spacePicker } from './space-picker.svelte'
  import { SpaceTyping } from '../../space-pick/src/api'
  import { sharedWithYou } from '../../sharing/src/api'
  import { spendClick } from '../../ui-controls/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { withoutExtension } from '../../platform/src/api'
  import { type Space, workspace } from '../../workspace/src/api'

  const { close }: { close: () => void } = $props()
  function depthOf(path: string): number {
    const parts = path.split('/')
    const name = withoutExtension(parts.at(-1) ?? '')
    const heads = parts.length > 1 && (parts.at(-2) === name || /^_?index$/i.test(name))
    return parts.length - (heads ? 1 : 0)
  }
  function choose(space: Space) {
    close()
    if (space.id !== workspace.activeSpaceId) void workspace.showSpace(space.id)
  }
  function about(event: MouseEvent, space: Space) {
    menu.show(event, spaceMenu(space), { title: space.name })
  }
  function aboutShared(event: MouseEvent, item: SharedItem) {
    menu.show(
      event,
      [
        {
          label: 'Remove from your list',
          icon: LogOut,
          danger: true,
          run: () => void sharedWithYou.leave(item),
        },
      ],
      { title: item.name },
    )
  }
  const typing = new SpaceTyping(choose)
  $effect(() => () => typing.stop())
  $effect(() => {
    if (spacePicker.open) close()
  })
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="catch orden-scrim is-clear" onclick={close} onpointerdown={spendClick} out:letGo></div>

<div
  class="orden-layer spaces"
  data-spaces-open
  role="menu"
  aria-label="Spaces"
  onkeydowncapture={typing.press}
  use:trap
  use:roving={{
    current: '.is-on',
    wrap: true,
    quiet: '.more',
    open: (row) => row.click(),
    menu: (row, at) => row.dispatchEvent(at),
    leave: () => {
      close()
      return true
    },
  }}
  transition:arrive={{ y: -LIST_STEP }}
>
  {#if typing}
    <SpaceList {typing} {choose} {about} />
  {/if}

  <hr />

  <button
    class="orden-row"
    role="menuitem"
    onclick={() => {
      close()
      void newSpace()
    }}
  >
    <span class="orden-badge is-quiet" aria-hidden="true">
      <svg viewBox="0 0 13 13"><path d="M6.5 2v9M2 6.5h9" /></svg>
    </span>
    <span class="orden-row-label">New space</span>
  </button>

  {#if sharedWithYou.items.length}
    <hr />

    {#each sharedWithYou.byOwner as group (group.owner)}
      <div class="held" role="group" aria-label={group.owner}>
        <p class="from" aria-hidden="true">{group.owner}</p>

        {#each group.items as item (item.id)}
          <div class="line" role="none">
            <button
              class="orden-row"
              class:is-on={workspace.showingShared(item.id)}
              role="menuitem"
              title={item.name}
              onclick={() => {
                close()
                void sharedWithYou.open(item)
              }}
              oncontextmenu={(event) => aboutShared(event, item)}
              use:longPress={(event) => aboutShared(event, item)}
            >
              <span class="orden-badge is-quiet" aria-hidden="true">
                <FileMark mark={fileMark(item.path)} />
              </span>
              <span class="orden-row-label">{item.name}</span>
              <SharedMark label="Shared with you" />
            </button>

            <RowMore onclick={(event: MouseEvent) => aboutShared(event, item)} />
          </div>
          {#each sharedWithYou.below(item) as note (note.id)}
            <button
              class="orden-row below"
              class:is-on={workspace.showingShared(note.id)}
              role="menuitem"
              title={note.title}
              style:--depth={depthOf(note.path)}
              onclick={() => {
                close()
                void sharedWithYou.openBelow(item, note, (name, bytes, mime) => workspace.keepFile(name, bytes, mime))
              }}
            >
              <span class="orden-badge is-quiet" aria-hidden="true">
                <FileMark mark={fileMark(note.path)} />
              </span>
              <span class="orden-row-label">{note.title}</span>
            </button>
          {/each}
          {#if sharedWithYou.mayMake(item)}
            <button
              class="orden-row below"
              role="menuitem"
              onclick={() => {
                close()
                void sharedWithYou.makeNote(item)
              }}
            >
              <span class="orden-badge is-quiet" aria-hidden="true">
                <svg viewBox="0 0 13 13"><path d="M6.5 2v9M2 6.5h9" /></svg>
              </span>
              <span class="orden-row-label">New note</span>
            </button>
          {/if}
        {/each}
      </div>
    {/each}
  {/if}
</div>

<style>
  .below {
    padding-inline-start: calc(var(--row-pad) + var(--depth, 1) * var(--row-indent));
  }
  .spaces {
    position: absolute;
    top: 100%;
    left: var(--space-1);
    right: var(--space-1);
    z-index: var(--z-popover);
    padding: var(--space-1);
    max-height: 60vh;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .catch {
    position: fixed;
    inset: 0;
    z-index: calc(var(--z-popover) - 1);
  }
  .line {
    display: flex;
    align-items: center;
  }
  .line .orden-row {
    flex: 1;
    min-width: 0;
  }
  hr {
    margin: var(--space-1);
    border: none;
    border-top: 1px solid var(--line);
  }
  .held {
    display: contents;
  }
  .from {
    margin: var(--space-1) 0 2px;
    padding: 0 var(--row-pad);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  button:focus-visible {
    outline-offset: -1px;
  }
</style>
