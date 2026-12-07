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
    pdf: FileText,
    md: FileText,
    'md-assets': FileText,
    textbundle: FileText,
    rtf: FileText,
    txt: Text,
    html: Code,
    'html-bare': Code,
    docx: FilePen,
    epub: BookOpen,
    png: ImageIcon,
    jpg: ImageIcon,
    svg: Shapes,
  }
  const NAMES: Partial<Record<ExportId, string>> = { svg: 'SVG' }
  const ENDINGS: Partial<Record<ExportId, string>> = { svg: 'svg' }
  const formats = [...EXPORT_FORMATS, ...EXPORT_VARIANTS]
  const nameOf = (id: ExportId) => formats.find((one) => one.id === id)?.label ?? NAMES[id] ?? id
  const endingOf = (id: ExportId) => formats.find((one) => one.id === id)?.extension ?? ENDINGS[id] ?? ''
  const exportKind = $derived(exportKindFor(kind))
  const outs = $derived(outsFor(kind))
  const first = $derived(outs.first)
  const rest = $derived(outs.rest)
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
  {#each first as id (id)}
    {@render row(id, ICONS[id] ?? FileText, nameOf(id), endingOf(id), () => void run(id))}
  {/each}
  {#if more}
    {#each rest as id (id)}
      {@render row(id, ICONS[id] ?? FileText, nameOf(id), endingOf(id), () => void run(id))}
    {/each}
  {:else if rest.length}
    <button class="orden-row out quiet" type="button" onclick={() => (more = true)}>
      <Icon icon={ChevronDown} size="md" /><span class="orden-row-label">More formats</span><span class="ext"
        >{rest.length}</span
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

{#snippet row(id: ExportId, icon: IconNode, name: string, ending: string, go: () => void)}
  <button class="orden-row out" type="button" data-export-out={id} onclick={go}>
    <Icon {icon} size="md" /><span class="orden-row-label">{name}</span>{#if ending}<span class="ext">.{ending}</span
      >{/if}
  </button>
{/snippet}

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
