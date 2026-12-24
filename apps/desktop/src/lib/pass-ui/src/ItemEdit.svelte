<script lang="ts">
  import { blank } from '@orden/pass/envelope'
  import type { Alias, Card, Content, Custom, FieldKind, Identity, Login, SshKey, Wifi } from '@orden/pass/types'
  import { normalizeUrl } from '@orden/pass/urls'
  import { onMount, untrack } from 'svelte'
  import { Cross, viewport } from '../../ui-kit/src/api'
  import { Select } from '../../ui-controls/src/api'
  import {
    type AliasAsk,
    createdAlias,
    type Editing,
    FIELD_ICONS,
    foldersInOrder,
    mayEdit,
    mergedFields,
    newField,
    pass,
    type PassUi,
    type Picked,
  } from '../../pass-sync/src/api'
  import AddField from './AddField.svelte'
  import AliasEdit from './AliasEdit.svelte'
  import AttachmentsEdit from './AttachmentsEdit.svelte'
  import CardEdit from './CardEdit.svelte'
  import { Doing } from './doing.svelte'
  import EditCard from './EditCard.svelte'
  import EditField from './EditField.svelte'
  import FieldsEdit from './FieldsEdit.svelte'
  import IdentityEdit from './IdentityEdit.svelte'
  import LoginEdit from './LoginEdit.svelte'
  import OtherEdit from './OtherEdit.svelte'

  const { ui }: { ui: PassUi } = $props()
  const source: Editing = untrack(() => ui.editing) ?? { id: '', content: blank('note'), vault: '', folder: null }
  const { id, fresh } = source
  const typed = source.typed ?? source
  let draft = $state($state.snapshot(typed.content))
  let vault = $state(typed.vault)
  let folder = $state(typed.folder)
  let placed: Pick<Editing, 'vault' | 'folder'> = source
  let written = source.content
  let adding = $state.raw<Picked[]>(source.typed?.adding ?? [])
  let removing = $state.raw<string[]>(source.typed?.removing ?? [])
  let aliasAsk = $state.raw<AliasAsk | null>(null)
  const doing = new Doing()
  const keyOf = () => JSON.stringify([draft, vault, folder, adding.map((one) => one.name), removing])
  const baseline = JSON.stringify([source.content, source.vault, source.folder, [], []])
  const changed = $derived(keyOf() !== baseline)
  $effect(() => {
    ui.dirty = changed
  })
  onMount(() => {
    ui.asTyped = () => ({
      id,
      ...(fresh && { fresh }),
      content: written,
      vault: placed.vault,
      folder: placed.folder,
      typed: { content: $state.snapshot(draft), vault, folder, adding, removing },
    })
  })
  const vaults = $derived(pass.vaults.filter(mayEdit).map((one) => ({ value: one.id, label: one.name })))
  const folders = $derived([
    { value: '', label: 'No folder' },
    ...foldersInOrder(pass.vaults.find((one) => one.id === vault)?.folders ?? []).map((one) => ({
      value: one.id,
      label: `${' '.repeat(one.depth)}${one.name}`,
    })),
  ])
  const isNew = $derived(fresh === true && !pass.items.some((one) => one.id === id))
  const kept = $derived(pass.items.find((one) => one.id === id)?.attachments ?? [])
  const canSave = $derived(draft.title.trim() !== '' && vault !== '' && !doing.busy)
  function touched() {
    doing.wrong = ''
  }
  function cleaned(content: Content): Content {
    const title = content.title.trim()
    if (content.kind !== 'login') return { ...content, title }
    const websites = content.websites
      .map((one) => ({ ...one, url: normalizeUrl(one.url) ?? one.url.trim() }))
      .filter((one) => one.url !== '')
    return { ...content, title, websites }
  }
  async function saved() {
    const content = cleaned($state.snapshot(draft))
    const place = { vault, folder }
    if (isNew) placed = place
    let item = !isNew
      ? await pass.update(id, (now) => mergedFields(written, content, now))
      : content.kind === 'alias' && aliasAsk
        ? await createdAlias(aliasAsk, vault, content, folder, id)
        : await pass.create(vault, content, folder, id)
    written = content
    if (placed.vault !== place.vault || placed.folder !== place.folder) {
      await pass.move([id], place.vault, place.folder)
      placed = place
    }
    for (const file of removing) {
      item = await pass.detach(id, file)
      removing = removing.filter((one) => one !== file)
    }
    for (const file of adding) {
      item = await pass.attach(id, file)
      adding = adding.filter((one) => one !== file)
    }
    ui.edited(item, source)
  }
  function cancel() {
    void ui.leave().then((left) => {
      if (left) ui.edited(null)
    })
  }
  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      cancel()
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
  class="edit"
  onsubmit={(event) => {
    event.preventDefault()
    if (canSave) void doing.run(saved, 'The item could not be saved.')
  }}
  {onkeydown}
>
  <div class="head">
    <button type="button" class="orden-glyph" aria-label="Cancel" title="Cancel" onclick={cancel}>
      <Cross />
    </button>
    <h2 class="heading pass-title">{isNew ? 'New item' : 'Edit item'}</h2>
    <div class="place">
      <Select
        value={vault}
        options={vaults}
        label="Vault"
        onchange={(next: string) => {
          vault = next
          folder = null
        }}
      />
    </div>
    {#if folders.length > 1}
      <div class="place">
        <Select
          value={folder ?? ''}
          options={folders}
          label="Folder"
          onchange={(next: string) => (folder = next === '' ? null : next)}
        />
      </div>
    {/if}
    <button type="submit" class="orden-button save" disabled={!canSave} aria-busy={doing.busy}>
      {isNew ? 'Create' : 'Save'}
    </button>
  </div>

  <div class="body" data-scrolls>
    {#if doing.wrong}<p class="pass-wrong" role="alert">{doing.wrong}</p>{/if}

    <EditCard>
      <EditField
        label="Title"
        bind:value={draft.title}
        big
        placeholder="Untitled"
        autofocus={isNew || !viewport.touch}
        oninput={touched}
      />
    </EditCard>

    {#if draft.kind === 'login'}
      <LoginEdit {ui} bind:content={() => draft as Login, (next: Login) => (draft = next)} oninput={touched} />
    {:else if draft.kind === 'alias'}
      <AliasEdit
        bind:content={() => draft as Alias, (next: Alias) => (draft = next)}
        onask={(next: AliasAsk | null) => (aliasAsk = next)}
        fresh={isNew}
        oninput={touched}
      />
    {:else if draft.kind === 'card'}
      <CardEdit bind:content={() => draft as Card, (next: Card) => (draft = next)} oninput={touched} />
    {:else if draft.kind === 'identity'}
      <IdentityEdit bind:content={() => draft as Identity, (next: Identity) => (draft = next)} oninput={touched} />
    {:else if draft.kind === 'custom' || draft.kind === 'ssh' || draft.kind === 'wifi'}
      <OtherEdit
        {ui}
        bind:content={() => draft as Custom | SshKey | Wifi, (next: Custom | SshKey | Wifi) => (draft = next)}
        oninput={touched}
      />
    {/if}

    <EditCard>
      <EditField label="Note" icon={FIELD_ICONS.note} bind:value={draft.note} kind="multiline" oninput={touched} />
    </EditCard>

    {#if draft.fields.length}
      <EditCard>
        <FieldsEdit bind:fields={draft.fields} oninput={touched} />
      </EditCard>
    {/if}
    <AddField
      onadd={(kind: FieldKind) => {
        draft.fields = [...draft.fields, newField(kind)]
        touched()
      }}
    />

    <AttachmentsEdit {kept} bind:adding bind:removing oninput={touched} />
  </div>
</form>

<style>
  .edit {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    margin: 0;
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
  }
  .heading {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .place {
    flex: none;
    width: 10rem;
    max-width: 28%;
  }
  .save {
    flex: none;
  }
  .orden-glyph :global(.orden-cross) {
    width: var(--icon-lg);
    height: var(--icon-lg);
    stroke-width: 1.5;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
    padding: 0 var(--space-4) var(--space-6);
  }
</style>
