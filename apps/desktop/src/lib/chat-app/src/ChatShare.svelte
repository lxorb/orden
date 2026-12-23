<script lang="ts">
  import type { Arrived } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { Icon, iconLibrary } from '../../glyphs/src/api'
  import type { Asking, SharePlace, ShareSpace } from '../../share-sheet/src/api'
  import { initial, readIcon } from '../../ui-kit/src/api'
  import { spaceGroups } from './nav.svelte'
  import type { Sent, ShareChats } from './share'

  const {
    arrived,
    bytes,
    words,
    chats,
    here,
    send,
    Sheet,
    onanswer,
  }: {
    arrived: Arrived
    bytes: ReadonlyMap<number, Uint8Array>
    words: string
    chats: ShareChats
    here: string | null
    send: (chat: string, body: string) => Promise<void>
  } & Asking<Sent> = $props()
  const spaces = $derived(spaceGroups(account.spaces).flat())
  const placesOf = (space: string | null) =>
    chats.list.filter((one) => one.space === space).map((one) => ({ id: one.id, label: one.name ?? 'Chat' }))
  async function save(body: string, { id, label }: SharePlace, space: string | null) {
    await send(id, body)
    return { chat: id, space, where: label }
  }
</script>

<Sheet
  app="chat"
  heading="Send to Orden Chat"
  {arrived}
  {bytes}
  {words}
  titleLabel="Message"
  quotes={false}
  {spaces}
  {here}
  placesLabel="Chat"
  {placesOf}
  markOf={() => 'M10 4 8 20M16 4l-2 16M4.5 9h15M4 15h15'}
  action="Send"
  {save}
  failed={() => 'It could not be sent. Try again.'}
  {onanswer}
>
  {#snippet spaceMark(one: ShareSpace)}
    {@const found = spaces.find((each) => each.id === one.id)}
    {@const icon = readIcon(found?.icon ?? null)}
    {#if icon && iconLibrary.drawing(icon)}<Icon {icon} tint={found?.tint ?? null} />{:else}{initial(one.name)}{/if}
  {/snippet}
</Sheet>
