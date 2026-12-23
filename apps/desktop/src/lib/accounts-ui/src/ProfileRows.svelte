<script lang="ts">
  import { DIVIDER, dropOver, message, viewport, menu } from '../../ui-kit/src/api'
  import Camera from 'lucide/dist/esm/icons/camera.mjs'
  import ImagePlus from 'lucide/dist/esm/icons/image-plus.mjs'
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
  import { account } from '../../accounts/src/api'
  import { chooseFiles, PICTURES } from '../../ui-controls/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { Avatar } from '../../faces/src/api'
  import AvatarSheet from './AvatarSheet.svelte'
  import { removeFace } from '../../accounts/src/api'
  import BioRow from './BioRow.svelte'
  import StatusRow from './StatusRow.svelte'
  import {
    AVAILABILITIES,
    AVAILABILITY_INK,
    AVAILABILITY_MARKS,
    AVAILABILITY_WORDS,
    availabilityOf,
    chooseAvailability,
    readAvailability,
  } from '../../accounts/src/api'
  import { Glyph as Mark, Hint } from '../../ui-controls/src/api'
  import type { Snippet } from 'svelte'

  const { children }: { children?: Snippet } = $props()

  const user = $derived(account.user)
  let source = $state.raw<{ file: Blob } | { camera: true } | null>(null)
  const closes = (one: typeof source) => () => {
    if (source === one) source = null
  }
  let wrong = $state<string | null>(null)
  let over = $state(false)
  const camera = typeof navigator !== 'undefined' && (viewport.touch || !!navigator.mediaDevices)
  async function kept(work: () => Promise<void>) {
    wrong = null
    try {
      await work()
    } catch (error) {
      wrong = message(error, 'that did not work')
    }
  }
  async function choose(fromCamera = false) {
    const [file] = await chooseFiles({ accept: PICTURES, camera: fromCamera })
    if (file) source = { file }
  }
  function takePhoto() {
    if (viewport.touch) void choose(true)
    else source = { camera: true }
  }
  function change(event: MouseEvent) {
    menu.show(
      event,
      [
        { label: 'Upload picture', icon: ImagePlus, asks: true, run: () => void choose() },
        ...(camera ? [{ label: 'Take photo', icon: Camera, asks: true, run: takePhoto }] : []),
        ...(user?.avatar
          ? [DIVIDER, { label: 'Remove picture', icon: Trash, danger: true, run: () => void kept(removeFace) }]
          : []),
      ],
      { title: 'Picture', opener: event.currentTarget as HTMLElement },
    )
  }
  function given(files: FileList | null | undefined) {
    const file = [...(files ?? [])].find((one) => one.type.startsWith('image/'))
    if (file) source = { file }
  }
</script>

{#if user}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="profile" onpaste={(event) => given(event.clipboardData?.files)}>
    <span
      class="picture"
      class:over
      use:dropOver={(event) => {
        event.preventDefault()
        over = true
      }}
      ondragleave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) over = false
      }}
      ondrop={(event) => {
        event.preventDefault()
        over = false
        given(event.dataTransfer?.files)
      }}
    >
      <Avatar
        face={{
          name: account.name ?? '',
          avatar: user.avatar ?? null,
          key: user.id,
        }}
        size={80}
        label="Change picture"
        popup="menu"
        onpress={change}
      />
      <span class="edit" aria-hidden="true"><Mark node={Pencil} /></span>
    </span>
    <span class="who">
      <b>{account.name ?? ''}</b>
      {#if user.email}<small>{user.email}</small>{/if}
    </span>
  </div>

  {@render children?.()}

  <div class="card">
    <BioRow />
    <StatusRow />

    {#if account.statusShown}
      <div class="orden-setting setting">
        <span class="name"
          ><span class="orden-named"
            >Status<Hint
              text="What the others see of you on every device. Do not disturb silences chat notifications; Offline hides that you are here."
            /></span
          ></span
        >
        <Select
          value={availabilityOf(user)}
          options={AVAILABILITIES.map((one) => ({
            value: one,
            label: AVAILABILITY_WORDS[one],
            icon: AVAILABILITY_MARKS[one],
            tint: AVAILABILITY_INK[one],
          }))}
          label="Status"
          onchange={(value: string) => void kept(() => chooseAvailability(readAvailability(value)))}
        />
      </div>
    {/if}
  </div>
  {#if wrong}<p class="wrong">{wrong}</p>{/if}

  {#if source}
    <AvatarSheet {source} onclose={closes(source)} />
  {/if}
{/if}

<style>
  .profile {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .who b {
    overflow: hidden;
    font-family: var(--font-ui);
    font-size: 20px;
    font-weight: var(--weight-strong);
    color: var(--text-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .who small {
    overflow: hidden;
    font-size: var(--text-sm);
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .picture {
    position: relative;
    flex: none;
    display: grid;
    border-radius: 50%;
  }
  .edit {
    --mark: 22px;
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: color-mix(in srgb, var(--bg) 58%, transparent);
    color: var(--text-strong);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .picture:hover .edit {
      opacity: 1;
    }
  }
  .picture:has(:focus-visible) .edit,
  .picture.over .edit {
    opacity: 1;
  }
  .picture.over {
    outline: var(--drop-ring);
    outline-offset: 3px;
  }
  @media (hover: none) {
    .edit {
      --mark: 15px;
      inset: auto -2px -2px auto;
      width: 28px;
      height: 28px;
      background: var(--surface-3);
      color: var(--text-strong);
      box-shadow: 0 0 0 2px var(--surface);
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .edit {
      transition: none;
    }
  }
  .wrong {
    margin: var(--space-2) 0 0;
    color: var(--danger);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
</style>
