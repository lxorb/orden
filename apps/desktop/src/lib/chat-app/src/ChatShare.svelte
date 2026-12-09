<script lang="ts">
  import type { Arrived } from '@orden/contracts'
  import { Icon, iconLibrary } from '../../glyphs/src/api'
  import { initial, readIcon, retried, Unloaded } from '../../ui-kit/src/api'
  import { account } from '../../accounts/src/api'
  import {
    countOf,
    keepShared,
    lastShared,
    pictureUrl,
    placeFor,
    previewOf,
    type SharePlace,
    type ShareSpace,
    spaceFor,
    shareSheet,
  } from '../../share-sheet/src/api'
  import { onDestroy } from 'svelte'
  import { spaceGroups } from './nav.svelte'
  import type { Sent, ShareChats } from './share'

  const {
    arrived,
    bytes,
    words,
    chats,
    here,
    send,
    onsent,
  }: {
    arrived: Arrived
    bytes: ReadonlyMap<number, Uint8Array>
    words: string
    chats: ShareChats
    here: string | null
    send: (chat: string, body: string) => Promise<void>
    onsent: (sent: Sent | null) => void
  } = $props()
  const APP = 'chat'
  // svelte-ignore state_referenced_locally
  const preview = { ...previewOf(arrived), lines: '' }
  // svelte-ignore state_referenced_locally
  const count = arrived.items.length > 1 ? countOf(arrived) : ''
  // svelte-ignore state_referenced_locally
  const thumb = pictureUrl(arrived, bytes)
  onDestroy(() => thumb && URL.revokeObjectURL(thumb))
  const last = lastShared(APP)
  const held = $derived(spaceGroups(account.spaces).flat())
  let open = $state(true)
  // svelte-ignore state_referenced_locally
  let title = $state<string | null>(words)
  let picked = $state<string | null>(null)
  let picks = $state<Record<string, string>>({})
  let busy = $state(false)
  let trouble = $state('')
  const space = $derived(spaceFor(held, picked, last.space, here))
  const places = $derived<SharePlace[]>(
    chats.list.filter((one) => one.space === space).map((one) => ({ id: one.id, label: one.name ?? 'Chat' })),
  )
  const place = $derived(space === null ? null : placeFor(places, picks[space] ?? last.places[space]))
  async function save() {
    if (space === null || place === null || busy) return
    const sent: Sent = { chat: place, space, where: places.find((one) => one.id === place)?.label ?? 'Chat' }
    busy = true
    trouble = ''
    try {
      await send(sent.chat, (title ?? '').trim())
      keepShared(APP, sent.space, sent.chat)
      open = false
      onsent(sent)
    } catch {
      trouble = 'It could not be sent. Try again.'
    } finally {
      busy = false
    }
  }
  function cancel() {
    open = false
    onsent(null)
  }
  const sheet = retried(shareSheet)
</script>

{#await sheet() then { default: ShareSheet }}
  <ShareSheet
    {open}
    heading="Send to Orden Chat"
    {preview}
    {count}
    {thumb}
    {title}
    ontitle={(typed: string) => (title = typed)}
    titleLabel="Message"
    spaces={held.map((one) => ({ id: one.id, name: one.name }))}
    {space}
    onspace={(id: string) => (picked = id)}
    placesLabel="Chat"
    {places}
    {place}
    onplace={(id: string) => space !== null && (picks = { ...picks, [space]: id })}
    action="Send"
    {busy}
    {trouble}
    onsave={() => void save()}
    oncancel={cancel}
  >
    {#snippet spaceMark(one: ShareSpace)}
      {@const found = held.find((each) => each.id === one.id)}
      {@const icon = readIcon(found?.icon ?? null)}
      <span class="space">
        {#if icon && iconLibrary.drawing(icon)}<Icon {icon} tint={found?.tint ?? null} />{:else}{initial(one.name)}{/if}
      </span>
    {/snippet}
    {#snippet placeMark()}
      <svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4 8 20M16 4l-2 16M4.5 9h15M4 15h15" /></svg>
    {/snippet}
  </ShareSheet>
{:catch}
  <Unloaded />
{/await}

<style>
  .space {
    display: grid;
    place-items: center;
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
  .mark {
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
