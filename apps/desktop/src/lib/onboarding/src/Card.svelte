<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    label: string
    checked: boolean
    tight?: boolean
    onpick: () => void
    children: Snippet
  }
  const { label, checked, tight = false, onpick, children }: Props = $props()
</script>

<button class="o-card card" class:tight type="button" role="radio" aria-checked={checked} onclick={onpick}>
  {@render children()}
  <span class="label"><span class="o-ring ring" aria-hidden="true"></span>{label}</span>
</button>

<style>
  .card {
    padding: 14px 12px 12px;
    font-size: 14px;
  }
  .ring {
    width: 18px;
    height: 18px;
  }
  .label {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  @media (max-width: 640px) {
    .tight {
      padding: 10px 8px;
    }
  }
</style>
