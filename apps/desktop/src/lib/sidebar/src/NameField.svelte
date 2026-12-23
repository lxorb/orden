<script lang="ts" generics="Named">
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { hang } from '../../ui-kit/src/api'
  import { dur, fly } from '../../platform/src/api'
  import { faultSaid, nameFault, nameToCommit } from '../../platform/src/api'
  import { caretAtEnd, selectAll, selectStem } from '../../ui-kit/src/api'

  interface Props {
    of: Named
    value: string
    extension?: string
    current?: string | undefined
    taken?: readonly string[]
    appending?: boolean
    oncommit: (named: Named, name: string) => void
    oncancel: (named: Named) => void
    wrong?: boolean
  }
  /* eslint-disable prefer-const, no-useless-assignment -- `wrong` is bindable: a
     $props() pattern cannot be split, and what reads it is the row outside */
  let {
    of,
    value,
    extension = '',
    current,
    taken = [],
    appending = false,
    oncommit,
    oncancel,
    wrong = $bindable(false),
  }: Props = $props()
  /* eslint-enable prefer-const, no-useless-assignment */
  const named = untrack(() => of)
  let typed = $state(untrack(() => value))
  const fault = $derived(nameFault({ typed, extension, taken, current }))
  const amiss = $derived(fault !== null && fault !== 'empty')
  $effect(() => {
    wrong = amiss
    return () => {
      wrong = false
    }
  })
  const reason = $derived(faultSaid(fault))
  let settled = false
  function leave() {
    if (settled) return
    settled = true
    const name = nameToCommit({ typed, extension, taken, was: value, current })
    if (name === null) oncancel(named)
    else oncommit(named, name)
  }
  function escape() {
    if (settled) return
    settled = true
    oncancel(named)
  }
  function caret(node: HTMLInputElement) {
    if (appending) return caretAtEnd(node)
    const carries = extension !== '' && value.toLowerCase().endsWith(extension.toLowerCase())
    return carries ? selectStem(node) : selectAll(node)
  }
</script>

<span class="naming" class:wrong={amiss}>
  <input
    bind:value={typed}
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
        escape()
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
