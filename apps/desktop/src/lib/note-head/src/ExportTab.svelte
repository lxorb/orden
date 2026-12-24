<script lang="ts">
  import type { IconNode } from 'lucide'
  import BookOpen from 'lucide/dist/esm/icons/book-open.mjs'
  import ChevronDown from 'lucide/dist/esm/icons/chevron-down.mjs'
  import Code from 'lucide/dist/esm/icons/code.mjs'
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import FilePen from 'lucide/dist/esm/icons/file-pen.mjs'
  import FileText from 'lucide/dist/esm/icons/file-text.mjs'
  import ImageIcon from 'lucide/dist/esm/icons/image.mjs'
  import Printer from 'lucide/dist/esm/icons/printer.mjs'
  import Shapes from 'lucide/dist/esm/icons/shapes.mjs'
  import Text from 'lucide/dist/esm/icons/text-align-start.mjs'
  import { commandRows, commandRowsLoaded, runCommand } from '@orden/contracts'
  import { EXPORT_FORMATS, EXPORT_VARIANTS, type ExportId, printable } from '../../export-formats/src/api'
  import { outsFor } from './outs'
  import { workspace } from '../../workspace/src/api'
  import { copyText } from '../../ui-controls/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import Icon from './Icon.svelte'

  const { path, kind, ondone }: { path: string; kind: string; ondone: () => void } = $props()
  const ICONS: Partial<Record<ExportId, IconNode>> = {
    txt: Text,
    html: Code,
    'html-bare': Code,
    docx: FilePen,
    epub: BookOpen,
    png: ImageIcon,
    jpg: ImageIcon,
    svg: Shapes,
  }
  const FORMATS = [...EXPORT_FORMATS, ...EXPORT_VARIANTS, { id: 'svg', label: 'SVG', extension: 'svg' } as const]
  const outs = $derived(outsFor(kind))
  let more = $state(false)
  const shown = $derived(
    [...outs.first, ...(more ? outs.rest : [])].flatMap((id) => FORMATS.find((one) => one.id === id) ?? []),
  )
  const keys = $derived(shortcuts.hint('app.print'))
  async function run(id: ExportId) {
    ondone()
    await commandRowsLoaded()
    const command = commandRows('export').find((one) => one.id === `export-${id}`)
    if (command && !command.disabled) command.run()
  }
  function copyMarkdown() {
    ondone()
    const doc = workspace.tabs.find((one) => one.path === path)?.doc
    if (doc !== undefined) void copyText(doc)
  }
  function print() {
    ondone()
    void runCommand('export.print')
  }
</script>

<div class="rows">
  {#each shown as { id, label, extension } (id)}
    <button class="orden-row out" type="button" data-export-out={id} onclick={() => void run(id)}>
      <Icon icon={ICONS[id] ?? FileText} size="md" /><span class="orden-row-label">{label}</span><span class="ext"
        >.{extension}</span
      >
    </button>
  {/each}
  {#if !more && outs.rest.length}
    <button class="orden-row out quiet" type="button" onclick={() => (more = true)}>
      <Icon icon={ChevronDown} size="md" /><span class="orden-row-label">More formats</span><span class="ext"
        >{outs.rest.length}</span
      >
    </button>
  {/if}
</div>
{#if printable(kind)}
  <div class="rows split">
    {#if kind === 'note'}
      <button class="orden-row out" type="button" onclick={copyMarkdown}>
        <Icon icon={Copy} size="md" /><span class="orden-row-label">Copy as Markdown</span>
      </button>
    {/if}
    <button class="orden-row out" type="button" data-export-print onclick={print}>
      <Icon icon={Printer} size="md" /><span class="orden-row-label">Print</span>
      {#if keys}<span class="ext"><kbd class="orden-keys">{keys}</kbd></span>{/if}
    </button>
  </div>
{/if}

<style>
  .rows {
    display: flex;
    flex-direction: column;
    margin: 0 calc(-1 * var(--space-2));
  }
  .split {
    margin-top: var(--space-1);
    padding-top: var(--space-1);
    border-top: 1px solid var(--line);
  }
  .out {
    color: var(--text);
  }
  .out :global(svg) {
    color: var(--muted);
  }
  .quiet {
    color: var(--muted-strong);
  }
  .ext {
    margin-inline-start: auto;
    display: inline-flex;
    align-items: center;
    line-height: 1;
    color: var(--muted);
    font-size: var(--text-xs);
  }
</style>
