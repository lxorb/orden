<script lang="ts">
  import { HEARD, type Heard } from './catalog'
  import Screen from './Screen.svelte'
  import { setup } from './setup-state.svelte'
  import { stepped } from '../../usage/src/api'

  let picked = $state<Heard | null>(null)
  const ICONS: Record<Heard, string> = {
    ai: 'M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9zM18.5 15l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z',
    friend:
      'M9 5.3a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5M17 7a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5M17 14c2 0 3.6 1.3 4.2 3.6',
    search: 'M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13M16 16l4.5 4.5',
    social: 'M4 5.5h16v10H9l-5 4z',
    other: 'M6 12h.01M12 12h.01M18 12h.01',
  }
  const done = () => setup.next('heard')
  function answered() {
    if (picked && setup.step === 'heard') stepped(`heard-${picked}`)
    done()
  }
</script>

<Screen
  title="How did you hear about Orden?"
  primary={{ label: 'Continue', disabled: picked === null, onclick: answered }}
  quiet={{ label: 'Skip', onclick: done }}
>
  <div class="o-list rise" role="radiogroup" aria-label="How did you hear about Orden?">
    {#each HEARD as one (one.id)}
      <button
        class="orden-row o-row reason"
        type="button"
        role="radio"
        aria-checked={picked === one.id}
        onclick={() => (picked = one.id)}
      >
        <span class="o-ico" class:dots={one.id === 'other'}>
          <svg class="orden-stroked" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[one.id]} /></svg>
        </span>
        <span>{one.name}</span>
        <svg class="check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </button>
    {/each}
  </div>
</Screen>

<style>
  .o-ico svg {
    width: 17px;
    height: 17px;
    stroke-width: 1.8;
  }
  .dots svg {
    stroke-width: 3.4;
  }
  .check {
    width: 20px;
    height: 20px;
    margin-inline-start: auto;
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.6;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0;
    transform: scale(0.4);
    transition: all 0.3s var(--ease-spring);
  }
  .reason[aria-checked='true'] .check {
    opacity: 1;
    transform: none;
  }
</style>
