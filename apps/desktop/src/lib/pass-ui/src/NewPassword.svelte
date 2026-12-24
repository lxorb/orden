<script lang="ts">
  import StrengthMeter from './StrengthMeter.svelte'

  const { label, wrong, onchosen }: { label: string; wrong: string; onchosen: (password: string | null) => void } =
    $props()
  const LEAST = 8
  let password = $state('')
  let again = $state('')
  const short = $derived(password !== '' && password.length < LEAST)
  const differ = $derived(again !== '' && again !== password)
  const said = $derived(short ? `At least ${LEAST} characters` : differ ? 'The two passwords differ' : wrong)
  const typed = () => onchosen(password.length >= LEAST && again === password ? password : null)
</script>

<input
  class="orden-field"
  type="password"
  autocomplete="new-password"
  placeholder={label}
  aria-label={label}
  aria-invalid={short}
  bind:value={password}
  oninput={typed}
/>
<StrengthMeter {password} />
<input
  class="orden-field"
  type="password"
  autocomplete="new-password"
  placeholder="Type it again"
  aria-label="Type it again"
  aria-invalid={differ}
  bind:value={again}
  oninput={typed}
/>
{#if said}<p class="orden-wrong" role="alert">{said}</p>{/if}
