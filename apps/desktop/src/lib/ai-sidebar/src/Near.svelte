<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Turn } from '../../ai-providers/src/api'
  import { chat } from './chat-parts'
  import type { Told } from './told'

  const { id, said }: { id: string; said: Snippet<[Turn, number, Told]> } = $props()
  const ENOUGH = 4000
  const EACH = 200
  const watched = $derived(chat.watched[id])
  const turns = $derived([...(watched?.turns ?? [])])
  const long = ({ draft, parts }: Turn) =>
    parts.reduce(
      (sum, part) => sum + (part.kind === 'text' ? part.text.length : EACH),
      EACH + (draft?.text.length ?? 0),
    )
  const from = $derived.by(() => {
    let left = ENOUGH
    let at = turns.length
    for (const turn of [...turns].reverse()) {
      if (left <= 0) break
      left -= long(turn)
      at--
    }
    return at
  })
  const last = $derived(turns.map((one) => one.role).lastIndexOf('model'))
  const told = $derived<Told>({ id, thread: chat.threadOf(id), turns, last, answer: watched?.answer, asks: [] })
  $effect(() => chat.peek(id))
</script>

{#each turns.slice(from) as turn, at (turn.id)}
  {@render said(turn, from + at, told)}
{/each}
