<script lang="ts">
  import { DIVIDER, dropOver, message, portal, viewport, menu, retried, Unloaded } from '../../ui-kit/src/api'
  import Camera from 'lucide/dist/esm/icons/camera.mjs'
  import ImagePlus from 'lucide/dist/esm/icons/image-plus.mjs'
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
  import { account } from '../../accounts/src/api'
  import { chooseFiles, PICTURES } from '../../ui-controls/src/api'
  import { type Box, Glyph } from '../../chat-kit/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { Avatar } from '../../faces/src/api'
  import AvatarSheet from './AvatarSheet.svelte'
  import type { Status } from '../../accounts/src/api'
  import { changeProfile, removeFace } from '../../accounts/src/api'
  import { stands } from '../../accounts/src/api'
  import { CLEARS, type Clears, clearsAt } from './clears'
  import {
    AVAILABILITIES,
    AVAILABILITY_INK,
    AVAILABILITY_MARKS,
    AVAILABILITY_WORDS,
    availabilityOf,
    chooseAvailability,
    readAvailability,
  } from '../../accounts/src/api'
  import { EditRow, EditSheet, Glyph as Mark, Hint } from '../../ui-controls/src/api'
  import type { Snippet } from 'svelte'

  const { children }: { children?: Snippet } = $props()

  const user = $derived(account.user)
  const status = $derived(user && stands(user.status, Date.now()) ? (user.status ?? null) : null)
  let source = $state.raw<{ file: Blob } | { camera: true } | null>(null)
  let clears = $state<Clears>('today')
  let wrong = $state<string | null>(null)
  let picking = $state.raw<Box | null>(null)
  let over = $state(false)
  const camera = typeof navigator !== 'undefined' && (viewport.touch || !!navigator.mediaDevices)
  const CLEAR_WORDS: Record<Clears, string> = {
    '30m': '30 minutes',
    '1h': '1 hour',
    '4h': '4 hours',
    today: 'Today',
    week: 'This week',
    never: 'Never',
  }
  async function kept(work: () => Promise<void>) {
    wrong = null
    try {
      await work()
    } catch (error) {
      wrong = message(error, 'that did not work')
    }
  }
  function withStatus(changes: Partial<Pick<Status, 'emoji' | 'text'>>) {
    const next = {
      emoji: status?.emoji ?? '',
      text: status?.text ?? '',
      ...changes,
    }
    const empty = !next.emoji.trim() && !next.text.trim()
    void kept(() =>
      changeProfile({
        status: empty ? null : { ...next, until: clearsAt(clears, new Date()) },
      }),
    )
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
  let editing = $state<'bio' | 'status' | null>(null)
  const draft = $state({ bio: '', emoji: '', text: '' })
  function open(which: 'bio' | 'status') {
    draft.bio = user?.bio ?? ''
    draft.emoji = status?.emoji ?? ''
    draft.text = status?.text ?? ''
    editing = which
  }
  function pickEmoji(from: HTMLElement) {
    const box = from.getBoundingClientRect()
    picking = { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
  }
  function given(files: FileList | null | undefined) {
    const file = [...(files ?? [])].find((one) => one.type.startsWith('image/'))
    if (file) source = { file }
  }
  const emojis = retried(() => Promise.all([import('../../chat-kit/src/api'), import('../../emoji/src/api')]))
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
    <EditRow
      label="Bio"
      value={user.bio?.trim() ? user.bio : null}
      empty="None"
      hint="A few words about you that the others see on your profile."
      onedit={() => open('bio')}
    />
    <EditRow
      label="Status message"
      value={status && (status.emoji || status.text) ? [status.emoji, status.text].filter(Boolean).join(' ') : null}
      empty="None"
      hint="What you are up to, shown to the others beside your name until it clears."
      onedit={() => open('status')}
    />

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
    <AvatarSheet {source} onclose={() => (source = null)} />
  {/if}

  <EditSheet
    open={editing === 'bio'}
    title="Bio"
    ready={draft.bio !== (user.bio ?? '')}
    onsave={() => {
      editing = null
      void kept(() => changeProfile({ bio: draft.bio.trim() }))
    }}
    onclose={() => (editing = null)}
  >
    <label
      >Bio<textarea
        class="orden-field"
        rows="4"
        maxlength="190"
        placeholder="A few words about you"
        bind:value={draft.bio}
        data-lands></textarea></label
    >
  </EditSheet>

  <EditSheet
    open={editing === 'status'}
    title="Status message"
    onsave={() => {
      editing = null
      withStatus({ emoji: draft.emoji, text: draft.text.trim() })
    }}
    onclose={() => (editing = null)}
  >
    <div class="said">
      <button
        type="button"
        class="orden-glyph"
        aria-label="Emoji"
        title="Emoji"
        onclick={(event) => pickEmoji(event.currentTarget)}
        >{#if draft.emoji}{draft.emoji}{:else}<Glyph name="smile" />{/if}</button
      >
      <input
        class="orden-field"
        bind:value={draft.text}
        maxlength="100"
        aria-label="Status message"
        placeholder="What’s happening?"
        data-lands
      />
    </div>
    <label
      >Clear after<Select
        value={clears}
        options={CLEARS.map((one) => ({ value: one, label: CLEAR_WORDS[one] }))}
        label="Clear after"
        onchange={(value: string) => (clears = value as Clears)}
      /></label
    >
    {#if status && (status.emoji || status.text)}
      <button
        type="button"
        class="orden-chip is-quiet clear"
        onclick={() => {
          editing = null
          withStatus({ emoji: '', text: '' })
        }}>Clear status message</button
      >
    {/if}
  </EditSheet>

  {#if picking}
    {#await emojis() then [float, picker]}
      <div use:portal>
        <float.Float at={picking} label="Emoji" onclose={() => (picking = null)}>
          <picker.EmojiPicker
            onpick={(emoji: string) => {
              picking = null
              draft.emoji = emoji
            }}
          />
        </float.Float>
      </div>
    {:catch}
      <Unloaded />
    {/await}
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
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .setting .name {
    flex: 1;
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
  :global(.sheet.phone) .card {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    overflow: hidden;
  }
  :global(.sheet.phone) .setting {
    gap: var(--touch-gap);
    min-height: var(--touch-row);
    padding: var(--space-2) var(--touch-pad);
    font-size: var(--touch-text);
  }
  .said {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .said input {
    flex: 1;
  }
  .clear {
    align-self: flex-start;
  }
  .wrong {
    margin: var(--space-2) 0 0;
    color: var(--danger);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
</style>
