<script lang="ts">
  import { extensions } from './extensions.svelte'

  const { look }: { look: string } = $props()
  let link = $state('')
  async function add(event: SubmitEvent) {
    event.preventDefault()
    if (!link.trim()) return
    if (await extensions.install(link.trim())) link = ''
  }
</script>

<form class={look} onsubmit={add}>
  <input
    class="orden-field"
    type="url"
    bind:value={link}
    placeholder="Paste a Chrome Web Store or Firefox Add-ons link"
    aria-label="Paste a Chrome Web Store or Firefox Add-ons link"
    spellcheck="false"
    autocomplete="off"
    disabled={extensions.installing !== null}
  />
</form>

<style>
  input {
    flex: 1;
    min-width: 0;
  }
</style>
