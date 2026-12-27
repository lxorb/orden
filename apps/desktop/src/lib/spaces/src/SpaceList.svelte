<script lang="ts">
  import { tick } from 'svelte'
  import RowMore from './RowMore.svelte'
  import SpaceRow from './SpaceRow.svelte'
  import type { SpaceTyping } from '../../space-pick/src/api'
  import { type Space, workspace } from '../../workspace/src/api'

  const {
    typing,
    choose,
    about,
  }: {
    typing: SpaceTyping
    choose: (space: Space) => void
    about?: (event: MouseEvent, space: Space) => void
  } = $props()
  const buttons: Record<number, HTMLButtonElement> = {}
  const shown = $derived(
    typing.reading.shown.flatMap((at) => {
      const space = workspace.shownSpaces[at]
      return space ? [{ space, at }] : []
    }),
  )
  $effect(() => {
    const best = typing.reading.best
    if (best >= 0) void tick().then(() => buttons[best]?.focus())
  })
</script>

{#each shown as { space, at }, index (space.id)}
  {@const before = shown[index - 1]}
  {#if before && workspace.sharedRoot(before.space.root) !== workspace.sharedRoot(space.root)}
    <hr class="orden-menu-line" data-shared-line />
  {/if}
  {@const on = space.id === workspace.activeSpaceId}
  <RowMore
    {on}
    space={space.id}
    choose={() => choose(space)}
    about={about && ((event: MouseEvent) => about(event, space))}
    held={(button: HTMLButtonElement) => {
      buttons[at] = button
    }}
  >
    <SpaceRow {space} place={at} typed={typing.typed} held={typing.held} {on} />
  </RowMore>
{/each}
