<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import { message } from '../../ui-kit/src/api'
  import { pass, type Person } from '../../pass-sync/src/api'
  import { arrived } from './arrived'

  const {
    read,
    disabled,
    onmatch,
    onwrong,
    children,
  }: {
    read: () => Promise<Person | undefined>
    disabled: boolean
    onmatch?: (sure: Person) => void
    onwrong: (words: string) => void
    children?: Snippet<[Person]>
  } = $props()
  let found = $state.raw<Person>()
  let stop: (() => void) | undefined
  function takes(work: Promise<Person | undefined>, refusal: string, then?: (person: Person) => void) {
    stop = arrived(
      work,
      (person) => {
        found = person
        if (person) then?.(person)
      },
      (error) => onwrong(message(error, refusal)),
    )
  }
  onMount(() => {
    takes(read(), 'The safety code could not be read.')
    return () => stop?.()
  })
</script>

{#if found?.code === null}
  <p class="orden-quiet" data-safety>They have not set up Pass yet. Confirm them here once they have.</p>
{:else if found}
  {@const person = found}
  {#if person.known === 'changed'}
    <p class="orden-wrong" role="alert" data-changed>
      Their key is not the one this device knew. Check their safety code with them again.
    </p>
  {/if}
  <p class="safety" data-safety>
    <span class="orden-quiet">Safety code</span>
    <code dir="ltr">{person.code}</code>
    {#if person.known === 'confirmed'}
      <span class="orden-quiet" data-matched>Checked</span>
    {:else}
      <button
        class="orden-button is-soft"
        type="button"
        {disabled}
        onclick={() => takes(pass.codesMatch(person), 'The safety code could not be kept.', onmatch)}
        >Codes match</button
      >
    {/if}
  </p>
  {@render children?.(person)}
{/if}
