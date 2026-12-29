<script lang="ts">
  import type { Snippet } from 'svelte'
  import Card from './Card.svelte'
  import Logo from './Logo.svelte'

  interface Props {
    id?: string
    name: string
    icon?: string | null
    colour?: string | null
    checked?: boolean
    later?: string
    glyph?: Snippet
    onpick: (id: string) => void
  }
  const { id = '', name, icon = null, colour = null, checked = false, later = '', glyph, onpick }: Props = $props()
</script>

<Card {checked} onpick={() => onpick(id)}>
  <span class="mark" class:later>
    {#if glyph}{@render glyph()}{:else}<Logo {name} {icon} {colour} />{/if}
  </span>
  <span class="label orden-one-line">{name}</span>
  {#if later}<span class="soon">{later}</span>{/if}
</Card>

<style>
  .mark {
    width: 40px;
    height: 40px;
    margin-top: 18px;
    display: grid;
    place-items: center;
  }
  .later {
    opacity: 0.55;
  }
  .label {
    display: block;
    max-width: 100%;
    font-size: var(--text-sm);
  }
  .soon {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 7px;
    font-size: var(--text-xs);
    color: var(--muted);
    text-align: center;
  }
</style>
