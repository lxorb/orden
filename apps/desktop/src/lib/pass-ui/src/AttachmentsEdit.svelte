<script lang="ts">
  import { MOST_FILE_BYTES } from '@orden/pass/file-sizes'
  import type { Attachment } from '@orden/pass/types'
  import Paperclip from 'lucide/dist/esm/icons/paperclip.mjs'
  import X from 'lucide/dist/esm/icons/x.mjs'
  import { chooseFiles } from '../../ui-controls/src/api'
  import { newId, type Picked } from '../../pass-sync/src/api'
  import Act from './Act.svelte'
  import AttachmentLine from './AttachmentLine.svelte'
  import Glyph from './Glyph.svelte'

  /* eslint-disable prefer-const, @typescript-eslint/no-useless-default-assignment -- the lists are bindable, and a $props() pattern cannot be split */
  let {
    kept,
    adding = $bindable(),
    removing = $bindable(),
    oninput,
  }: {
    kept: Attachment[]
    adding: Picked[]
    removing: string[]
    oninput: () => void
  } = $props()
  /* eslint-enable prefer-const, @typescript-eslint/no-useless-default-assignment */
  let over = $state(false)
  let wrong = $state<string | null>(null)
  const shown = $derived(kept.filter((one) => !removing.includes(one.id)))
  function taken(one: Picked) {
    adding = [...adding, one]
    oninput()
  }
  async function took(files: readonly File[]) {
    wrong = null
    const fitting = files.filter((one) => one.size <= MOST_FILE_BYTES)
    if (fitting.length < files.length) wrong = 'A file can be at most 100 MB.'
    for (const one of fitting) {
      try {
        const bytes = new Uint8Array(await one.arrayBuffer())
        taken({ id: newId(), name: one.name, type: one.type, bytes })
      } catch {
        wrong = `${one.name} could not be read.`
      }
    }
  }
  const choose = () => void chooseFiles({ multiple: true }).then(took)
  function dropped(event: DragEvent) {
    event.preventDefault()
    over = false
    void took([...(event.dataTransfer?.files ?? [])])
  }
  function hovered(event: DragEvent) {
    event.preventDefault()
    over = true
  }
</script>

{#snippet line(name: string, size: number, remove: () => void)}
  <AttachmentLine {name} {size}>
    <Act
      icon={X}
      label="Remove {name}"
      title="Remove"
      onclick={() => {
        remove()
        oninput()
      }}
    />
  </AttachmentLine>
{/snippet}

<section
  class="files"
  class:over
  aria-label="Attachments"
  ondragenter={hovered}
  ondragover={hovered}
  ondragleave={() => (over = false)}
  ondrop={dropped}
>
  {#if shown.length || adding.length}
    <div class="pass-stack">
      {#each shown as file (file.id)}
        {@render line(file.name, file.size, () => (removing = [...removing, file.id]))}
      {/each}
      {#each adding as file, index (index)}
        {@render line(file.name, file.bytes.length, () => (adding = adding.filter((_, at) => at !== index)))}
      {/each}
    </div>
  {/if}
  <button class="orden-button is-quiet is-soft attach" type="button" onclick={choose}>
    <Glyph icon={Paperclip} />Attach file
  </button>
  {#if wrong}<p class="orden-wrong" role="alert">{wrong}</p>{/if}
</section>

<style>
  .files {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    border-radius: var(--radius-md);
  }
  .files.over {
    outline: var(--drop-ring);
    outline-offset: 2px;
  }
  .attach {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
