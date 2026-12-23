<script lang="ts">
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { hang } from '../../ui-kit/src/api'
  import { dur, fly } from '../../platform/src/api'
  import { faultSaid, nameFault, nameToCommit } from '../../platform/src/api'
  import { caretAtEnd, selectAll, selectStem } from '../../ui-kit/src/api'
  import { type Naming, workspace } from '../../workspace/src/api'

  interface Props {
    naming: Naming
    value: string
    extension?: string
    current?: string | undefined
    taken?: readonly string[]
    wrong?: boolean
  }
  /* eslint-disable prefer-const, no-useless-assignment -- `wrong` is bindable: a
     $props() pattern cannot be split, and what reads it is the row outside */
  let { naming, value, extension = '', current, taken = [], wrong = $bindable(false) }: Props = $props()
  /* eslint-enable prefer-const, no-useless-assignment */
  const mine = untrack(() => naming)
  const was = untrack(() => value)
  let typed = $state(was)
  const fault = $derived(nameFault({ typed, extension, taken, current }))
  const amiss = $derived(fault !== null && fault !== 'empty')
  $effect(() => {
    wrong = amiss
    return () => {
      wrong = false
    }
  })
  const reason = $derived(faultSaid(fault))
  function type(text: string) {
    typed = text
    mine.draft = nameToCommit({ typed, extension, taken, was, current })
  }
  const leave = () => void workspace.named(mine, mine.draft)
  function caret(node: HTMLInputElement) {
    if (mine.appending) return caretAtEnd(node)
    const carries = extension !== '' && was.toLowerCase().endsWith(extension.toLowerCase())
    return carries ? selectStem(node) : selectAll(node)
  }
</script>

<span class="naming" class:wrong={amiss}>
  <input
    bind:value={() => typed, type}
    spellcheck="false"
    autocapitalize="off"
    autocorrect="off"
    enterkeyhint="done"
    aria-label="Name"
    aria-invalid={amiss}
    use:caret
    onblur={leave}
    onkeydown={(event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        leave()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        void workspace.named(mine, null)
      } else if (event.key === 'Tab') {
        event.preventDefault()
      }
    }}
  />

  {#if reason}
    <span
      class="orden-bubble reason"
      aria-live="polite"
      use:hang={{ side: 'below', gap: 4 }}
      transition:fly={{ y: -4, duration: dur(120), easing: cubicOut }}>{reason}</span
    >
  {/if}
</span>

<style>
  .naming {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
  }
  input {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
  }
  .wrong input:focus {
    box-shadow: none;
  }
  .reason {
    position: fixed;
    z-index: var(--z-bubble);
  }
</style>
