<script lang="ts">
  import Download from 'lucide/dist/esm/icons/download.mjs'
  import LifeBuoy from 'lucide/dist/esm/icons/life-buoy.mjs'
  import { pass } from '../../pass-sync/src/api'
  import { CopyButton } from '../../ui-controls/src/api'
  import Gate from './Gate.svelte'
  import Glyph from './Glyph.svelte'
  import { downloadRecovery } from './recovery'

  const { code, ondone }: { code: string; ondone: () => void } = $props()
</script>

<Gate
  icon={LifeBuoy}
  title="Your recovery key"
  line="It opens Pass if you forget your password. Keep it somewhere safe, away from this device."
>
  <output class="code" dir="ltr" aria-label="Recovery key">{code}</output>
  <div class="row">
    <CopyButton look="button" copy={() => pass.copy(code)} />
    <button class="orden-button is-quiet is-soft" type="button" onclick={() => downloadRecovery(code)}>
      <Glyph icon={Download} />Download
    </button>
  </div>
  <button class="orden-button" type="button" onclick={ondone}>I saved it</button>
</Gate>

<style>
  .code {
    display: block;
    padding: var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    font-family: var(--font-mono);
    font-size: var(--text-base);
    line-height: 1.6;
    letter-spacing: 0.04em;
    color: var(--text-strong);
    overflow-wrap: anywhere;
    -webkit-user-select: all;
    user-select: all;
  }
  .row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
