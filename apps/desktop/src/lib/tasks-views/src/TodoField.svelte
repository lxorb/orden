<script lang="ts">
  import { parseTodo } from '@orden/bases/language'
  import type { Snippet } from 'svelte'
  import { region } from '../../platform/src/api'
  import { ChipInput, Refusal, type Spot, type Token } from '../../ui-controls/src/api'
  import type { Adds } from './acts'
  import type { Shown } from './shown.svelte'

  /* eslint-disable prefer-const -- input is bindable, and a $props() pattern cannot be split */
  let {
    shown,
    input = $bindable(),
    children,
    ...rest
  }: {
    shown: Shown
    input?: HTMLInputElement | undefined
    children?: Snippet
    placeholder?: string
    'aria-label'?: string
    onkeydown?: (event: KeyboardEvent) => void
    onblur?: () => void
    [key: `data-${string}`]: boolean | string | undefined
  } = $props()
  /* eslint-enable prefer-const */
  let text = $state('')
  let kept = $state.raw<Spot[]>([])
  const readOf = (words: string) => parseTodo(words, [region()], new Date(shown.now), { keep: kept })
  const read = $derived(readOf(text))
  const offers = (token: Token) =>
    shown.labels
      .filter((one) => one.toLowerCase().startsWith(token.query.toLowerCase()))
      .map((one) => ({ value: one, label: one, kind: 'tag' }))
  let refusal = $state.raw<{ text: string; why: string } | null>(null)
  let asked = ''
  let adding: Promise<boolean> | null = null
  const without = (words: string, sent: string) => (words.startsWith(sent) ? words.slice(sent.length) : words)
  async function send(adds: Adds): Promise<boolean> {
    let added = false
    while (asked.trim()) {
      const sent = asked
      asked = ''
      const said = readOf(sent)
      const made = await adds({ ...said, title: said.title.trim() || sent.trim() })
      added = made.ok
      refusal = made.ok ? null : { text: sent, why: made.error.message }
      if (!made.ok) continue
      asked = without(asked, sent)
      if (text.startsWith(sent)) kept = []
      text = without(text, sent)
    }
    return added
  }
  export function add(adds: Adds): Promise<boolean> {
    asked = text
    return (adding ??= send(adds).finally(() => (adding = null)))
  }
  export const empty = (): boolean => text.trim() === ''
  export function put(words: string): void {
    text = words
    kept = []
  }
</script>

<div class="place">
  <label class="orden-field">
    {@render children?.()}
    <ChipInput bind:value={text} bind:kept bind:input chips={read.chips} signs={['#', '@', '%']} {offers} {...rest} />
  </label>
  {#if refusal?.text === text}
    <Refusal why={refusal.why} />
  {/if}
</div>

<style>
  .place {
    position: relative;
  }
</style>
