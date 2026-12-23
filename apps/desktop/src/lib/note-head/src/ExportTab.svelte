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
  import { exportKindFor, outsFor } from './outs'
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
  const FORMATS = new Map<ExportId, { label: string; extension: string }>(
    [...EXPORT_FORMATS, ...EXPORT_VARIANTS, { id: 'svg' as const, label: 'SVG', extension: 'svg' }].map((one) => [
      one.id,
      one,
    ]),
  )
  const exportKind = $derived(exportKindFor(kind))
  const outs = $derived(outsFor(kind))
  let more = $state(false)
  async function run(id: ExportId) {
    ondone()
    await commandRowsLoaded()
    const command = commandRows('export').find((one) => one.id === `export-${id}`)
    if (command && command.disabled !== true) command.run()
  }
  function copyMarkdown() {
    ondone()
    const tab = workspace.tabs.find((one) => one.path === path)
    if (tab && typeof tab.doc === 'string') void copyText(tab.doc)
  }
</script>

<div class="rows">
  {#each more ? [...outs.first, ...outs.rest] : outs.first as id (id)}
    {@const format = FORMATS.get(id)}
    <button class="orden-row out" type="button" data-export-out={id} onclick={() => void run(id)}>
      <Icon icon={ICONS[id] ?? FileText} size="md" /><span class="orden-row-label">{format?.label ?? id}</span
      >{#if format}<span class="ext">.{format.extension}</span>{/if}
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
{#if exportKind === 'note' || printable(exportKind)}
  <div class="rows split">
    {#if exportKind === 'note'}
      <button class="orden-row out" type="button" onclick={copyMarkdown}>
        <Icon icon={Copy} size="md" /><span class="orden-row-label">Copy as Markdown</span>
      </button>
    {/if}
    {#if printable(exportKind)}
      <button
        class="orden-row out"
        type="button"
        data-export-print
        onclick={() => {
          ondone()
          void runCommand('export.print')
        }}
      >
        <Icon icon={Printer} size="md" /><span class="orden-row-label">Print</span>
        {#if shortcuts.hint('app.print')}<span class="ext"
            ><kbd class="orden-keys">{shortcuts.hint('app.print')}</kbd></span
          >{/if}
      </button>
    {/if}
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
