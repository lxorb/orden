<script lang="ts">
  import { settingsWindow } from '@orden/contracts'
  import { iconChoice } from '../../icon-picker/src/api'
  import { canWriteAt, managesSpace } from '../../sharing/src/api'
  import { settingsSpace } from './api'
  import SpaceBadge from './SpaceBadge.svelte'
  import { EditRow, EditSheet, Switch } from '../../ui-controls/src/api'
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
    editing = false
    if (space && names && name && name !== space.name) void workspace.renameSpace(space.id, name)
  }
</script>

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
  <div class="orden-setting setting">
    <span class="name"><span class="what">Icon</span></span>
    <button class="orden-glyph" disabled={!icons} aria-label="Choose an icon" onclick={() => iconChoice.space(space.id)}
      ><SpaceBadge {space} /></button
    >
  </div>
  {#if chatting}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="orden-setting setting" class:pressable={turns} onclick={() => flip(!chatsOn)}>
      <span class="name">
        <span class="what">Chats</span>
        <small
          >{turns
            ? 'For everyone in this space. Turning them off hides the chats and keeps them.'
            : 'The owner or an admin of this space turns chats on or off.'}</small
        >
      </span>
      <Switch on={chatsOn} label="Chats" disabled={!turns} onchange={flip} />
    </div>
  {/if}
{/if}

<style>
  .name .what {
    display: block;
  }
  .name small {
    font-size: var(--text-xs);
    color: var(--muted);
  }
</style>
