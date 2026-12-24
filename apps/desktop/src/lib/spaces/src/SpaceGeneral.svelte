<script lang="ts">
  import { settingsWindow } from '@orden/contracts'
  import { iconChoice } from '../../icon-picker/src/api'
  import { canWriteAt, managesSpace } from '../../sharing/src/api'
  import { settingsSpace } from './api'
  import SpaceBadge from './SpaceBadge.svelte'
  import { EditRow, EditSheet, Setting, Switch } from '../../ui-controls/src/api'
  import { chatsIn } from '../../gates/src/api'
  import { workspace } from '../../workspace/src/api'
  import { chatsShown, turnChats, turnsChats } from './space-chats.svelte'

  const space = $derived(settingsSpace(settingsWindow().space))
  const names = $derived(space !== null && managesSpace(space.root))
  const icons = $derived(space !== null && canWriteAt(space.root))
  const chatting = $derived(space !== null && chatsShown(space.root))
  const turns = $derived(space !== null && turnsChats(space.root))
  const chatsOn = $derived(space !== null && chatsIn(space.root))
  const flip = (on: boolean) => {
    if (space && turns) void turnChats(space.root, on)
  }
  let editing = $state(false)
  let typed = $state('')
  function edit() {
    typed = space?.name ?? ''
    editing = true
  }
  function save() {
    const name = typed.trim()
    if (space && names && name && name !== space.name) void workspace.renameSpace(space.id, name)
  }
</script>

{#snippet chats()}
  <span class="orden-named">Chats</span>
  <small
    >{turns
      ? 'For everyone in this space. Turning them off hides the chats and keeps them.'
      : 'The owner or an admin of this space turns chats on or off.'}</small
  >
{/snippet}

{#if space}
  <EditRow label="Name" value={space.name} onedit={names ? edit : undefined} />
  <EditSheet open={editing} title="Rename space" ready={!!typed.trim()} onsave={save} onclose={() => (editing = false)}>
    <label
      >Name<input
        class="orden-field"
        bind:value={typed}
        aria-label="Space name"
        spellcheck="false"
        autocomplete="off"
        data-lands
      /></label
    >
  </EditSheet>
  <Setting label="Icon">
    <button class="orden-glyph" disabled={!icons} aria-label="Choose an icon" onclick={() => iconChoice.space(space.id)}
      ><SpaceBadge {space} /></button
    >
  </Setting>
  {#if chatting}
    <Setting label={chats} onpress={turns ? () => flip(!chatsOn) : undefined}>
      <Switch on={chatsOn} label="Chats" disabled={!turns} onchange={flip} />
    </Setting>
  {/if}
{/if}

<style>
  small {
    display: inline;
    margin: 0;
  }
</style>
