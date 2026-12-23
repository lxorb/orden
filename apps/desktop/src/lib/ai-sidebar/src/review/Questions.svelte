<script lang="ts">
  import { untrack } from 'svelte'
  import { AskCard, AskChoice } from '../../../chat-kit/src/api'
  import { replyTo } from '../chat-parts'
  import type { Question } from '../../../ai-providers/src/api'

  const { id, questions }: { id: string; questions: Question[] } = $props()
  class Said {
    picked = $state<string[]>([])
    typed = $state('')
  }
  const said = untrack(() => questions.map(() => new Said()))
  let answering = $state(false)
  const given = $derived(said.map(({ picked, typed }) => (typed.trim() ? [...picked, typed.trim()] : [...picked])))
  const complete = $derived(given.every((one) => one.length))
  const atOnce = $derived(questions.length === 1 && !questions[0]?.multiple)
  async function reply(dismiss = false) {
    if (answering || (!dismiss && !complete)) return
    answering = true
    await replyTo(id, dismiss ? null : given).catch(() => (answering = false))
  }
  function pick(at: number, label: string) {
    const one = said[at]
    if (!one) return
    const held = one.picked.includes(label)
    if (questions[at]?.multiple)
      one.picked = held ? one.picked.filter((other) => other !== label) : [...one.picked, label]
    else {
      one.picked = [label]
      one.typed = ''
    }
    if (atOnce) void reply()
  }
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    void reply()
  }
</script>

<AskCard>
  {#each questions as one, at (at)}
    {@const held = said[at]}
    <p dir="auto">{one.question}</p>
    {#each one.options as option, place (place)}
      <AskChoice
        {...option}
        on={!!held?.picked.includes(option.label)}
        disabled={answering}
        onpick={() => pick(at, option.label)}
      />
    {/each}
    {#if held && one.custom !== false}
      <input
        class="orden-field"
        placeholder={one.placeholder ?? (one.options.length ? 'Other' : '')}
        aria-label={one.question}
        disabled={answering}
        bind:value={held.typed}
        oninput={() => {
          if (!one.multiple) held.picked = []
        }}
        onkeydown={onKey}
      />
    {/if}
  {/each}
  {#snippet answers()}
    <button class="orden-button" disabled={answering || !complete} onclick={() => void reply()}>Send</button>
    <button class="orden-button is-quiet" disabled={answering} onclick={() => void reply(true)}>Dismiss</button>
  {/snippet}
</AskCard>
