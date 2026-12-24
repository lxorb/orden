<script lang="ts">
  import { sought } from '@orden/markdown/sought'
  import { parseTodo } from '@orden/bases/language'
  import type { Snippet } from 'svelte'
  import { region } from '../../platform/src/api'
  import { ChipInput, Refusal, type Spot, type Token } from '../../ui-controls/src/api'
  import { handing } from '../../tasks-model/src/api'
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
  let line = $state<{ cut(length: number): void }>()
  const readOf = (words: string) => parseTodo(words, [region()], new Date(shown.now), { keep: kept })
  const read = $derived(readOf(text))
  const offers = (token: Token) =>
    shown.labels
      .filter((one) => sought(one).startsWith(sought(token.query)))
      .map((one) => ({ value: one, label: one, kind: 'tag' }))
  let refusal = $state.raw<{ text: string; why: string } | null>(null)
  const hand = handing(
    () => text,
    (length) => line?.cut(length),
  )
  export const add = (adds: Adds): Promise<boolean> =>
    hand(async (words) => {
      const said = readOf(words)
      const made = await adds({ ...said, title: said.title.trim() || words.trim() })
      refusal = made.ok ? null : { text, why: made.error.message }
      return made.ok
    })
  export const empty = (): boolean => text.trim() === ''
  export function put(words: string): void {
    text = words
    kept = []
  }
</script>

<div class="place">
  <label class="orden-field">
    {@render children?.()}
    <ChipInput
      bind:this={line}
      bind:value={text}
      bind:kept
      bind:input
      chips={read.chips}
      signs={['#', '@', '%']}
      {offers}
      {...rest}
    />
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
