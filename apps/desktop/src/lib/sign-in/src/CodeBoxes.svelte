<script lang="ts">
  const { checking = false, onfull = () => undefined }: { checking?: boolean; onfull?: (code: string) => void } =
    $props()
  const LENGTH = 6
  let value = $state('')
  let field = $state<HTMLInputElement>()
  let within = $state(false)
  const at = $derived(Math.min(value.length, LENGTH - 1))
  export function focus() {
    field?.focus()
  }
  export function clear() {
    value = ''
  }
  function taken(event: Event) {
    const input = event.target as HTMLInputElement
    const was = value
    value = input.value.replace(/\D/g, '').slice(0, LENGTH)
    input.value = value
    if (value !== was && value.length === LENGTH) onfull(value)
  }
  function atEnd() {
    field?.setSelectionRange(value.length, value.length)
  }
</script>

<div class="digits" class:within dir="ltr">
  <input
    bind:this={field}
    {value}
    oninput={taken}
    onfocus={() => {
      within = true
      atEnd()
    }}
    onblur={() => (within = false)}
    onselect={atEnd}
    inputmode="numeric"
    autocomplete="one-time-code"
    maxlength={LENGTH}
    readonly={checking}
    aria-label="Sign-in code"
    data-lands
  />
  {#each { length: LENGTH }, index (index)}
    <span class="box" class:at={within && index === at} aria-hidden="true">{value.charAt(index)}</span>
  {/each}
</div>

<style>
  .digits {
    position: relative;
    display: inline-flex;
    gap: var(--space-2);
  }
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    opacity: 0;
    font-size: 16px;
  }
  .box {
    display: grid;
    place-items: center;
    width: 46px;
    height: 56px;
    font-size: 22px;
    font-weight: var(--weight-strong);
    border-radius: var(--radius-lg);
    border: 1px solid var(--line-strong);
    background: var(--card, var(--bg));
    color: var(--text);
    font-family: var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .box.at {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 28%, transparent);
  }
  @media (max-width: 640px) {
    .box {
      width: 40px;
      height: 50px;
    }
  }
</style>
