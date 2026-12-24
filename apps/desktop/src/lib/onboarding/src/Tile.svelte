<script lang="ts">
  import type { Snippet } from 'svelte'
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

<button
  class="o-card tile"
  class:later={!!later}
  type="button"
  role="radio"
  aria-checked={checked}
  onclick={() => onpick(id)}
>
  <span class="o-ring ring" aria-hidden="true"></span>
  <span class="mark">
    {#if glyph}{@render glyph()}{:else}<Logo {name} {icon} {colour} />{/if}
  </span>
  <span class="label orden-one-line">{name}</span>
  {#if later}<span class="soon">{later}</span>{/if}
</button>

<style>
  .tile {
    position: relative;
    height: 104px;
    padding: 18px 8px 0;
    font-size: 13px;
    min-width: 0;
  }
  .ring {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 16px;
    height: 16px;
    transition: all 0.25s var(--ease-out);
  }
  .mark {
    width: 40px;
    height: 40px;
    display: grid;
    place-items: center;
  }
  .later .mark {
    opacity: 0.55;
  }
  .label {
    display: block;
    max-width: 100%;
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
