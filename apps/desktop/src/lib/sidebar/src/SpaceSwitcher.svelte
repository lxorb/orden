<script lang="ts">
  import { arrive, leave, SharedMark, overlays, Door } from '../../ui-kit/src/api'
  import NameField from './NameField.svelte'
  import { shortcuts } from '../../shortcuts/src/api'
  import { chatsUnreadBesides, commitSpaceName, SpaceBadge } from '../../spaces/src/api'
  import { spacesMenu } from '../../surfaces/src/api'
  import { isShared } from '../../sharing/src/api'
  import { type Space, workspace } from '../../workspace/src/api'

  let open = $state(false)
  const here = $derived(workspace.activeSpace)
  const name = $derived(here?.name ?? 'Spaces')
  const otherSpaces = $derived(workspace.spaces.filter((space) => space.id !== here?.id).map((space) => space.name))
  let wrong = $state(false)
  $effect(() =>
    open
      ? overlays.show(
          () => (open = false),
          () => [...document.querySelectorAll('[data-spaces-open], [data-space-drop="switcher"]')],
        )
      : undefined,
  )
</script>

{#snippet mark()}
  {#if here}
    {@const space = here}
    <span class="mark">
      {#key space.id}
        <span class="fade" in:arrive={{ y: 0 }} out:leave={{ y: 0 }}>
          <SpaceBadge {space} unread={chatsUnreadBesides(workspace.shownSpaces, space.root)} />
        </span>
      {/key}
    </span>
  {/if}
{/snippet}

{#if here && workspace.naming?.path === here.root}
  <div class="name" class:is-wrong={wrong}>
    {@render mark()}
    <NameField
      of={here}
      value={here.name}
      taken={otherSpaces}
      bind:wrong
      oncommit={(space: Space, typed: string) => void commitSpaceName(space, typed)}
      oncancel={(space: Space) => workspace.naming?.path === space.root && workspace.cancelNaming()}
    />
    <svg class="chevron" viewBox="0 0 13 13"><path d="M3.6 5.2 6.5 8.1l2.9-2.9" /></svg>
  </div>
{:else}
  <button
    class="name"
    class:open
    data-space-drop="switcher"
    {@attach shortcuts.tip(() => name, 'space.switcher')}
    aria-haspopup="menu"
    aria-expanded={open}
    onclick={() => (open = !open)}
  >
    {@render mark()}
    <span class="orden-row-label">{name}</span>
    {#if here && isShared(here.root)}
      <SharedMark />
    {/if}
    <svg class="chevron" viewBox="0 0 13 13"><path d="M3.6 5.2 6.5 8.1l2.9-2.9" /></svg>
  </button>
{/if}

<Door {open} load={() => spacesMenu()} loud>
  {#snippet children(SpaceMenu)}
    <SpaceMenu close={() => (open = false)} />
  {/snippet}
</Door>

<style>
  .name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--row-height);
    padding: 0 calc(var(--row-pad) - var(--space-1));
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    text-align: start;
    cursor: default;
    transition: background var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .name:hover {
      background: var(--surface-hover);
    }
  }
  .name:active,
  .name.open {
    background: var(--surface-press);
  }
  .mark {
    position: relative;
    flex: none;
    display: grid;
    margin-inline-end: calc(var(--row-gap) - var(--space-1));
  }
  .mark > .fade {
    grid-area: 1 / 1;
  }
  .name .orden-row-label {
    flex: 0 1 auto;
  }
  .chevron {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    color: var(--muted);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .name.open .chevron {
    transform: rotate(180deg);
  }
</style>
