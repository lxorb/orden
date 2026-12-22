import { DEFAULT_PAGE_SETUP, ORIENTATIONS, type PageSetup, PAPER_SIZES } from '@orden/contracts'
import { setSnippets } from '@orden/editor'
import { invoke, isDesktop, isNative, isRecord, isString, keep, Kept, storedText } from '../../platform/src/api'

const APPEARANCE_KEY = 'orden:export-appearance'
type ExportAppearance = 'light' | 'dark' | 'app'
function readPage(kept: unknown): PageSetup {
  const saved = isRecord(kept) ? kept : {}
  return {
    paper: PAPER_SIZES.find((one) => one === saved.paper) ?? DEFAULT_PAGE_SETUP.paper,
    orientation: ORIENTATIONS.find((one) => one === saved.orientation) ?? DEFAULT_PAGE_SETUP.orientation,
    margin: isString(saved.margin) ? saved.margin : DEFAULT_PAGE_SETUP.margin,
    header: isString(saved.header) ? saved.header : DEFAULT_PAGE_SETUP.header,
    footer: isString(saved.footer) ? saved.footer : DEFAULT_PAGE_SETUP.footer,
  }
}
class Choices {
  pandoc = $state(false)
  private readonly kept = new Kept('orden:page', readPage)
  get page(): PageSetup {
    return this.kept.value
  }
  exportAppearance = $state<ExportAppearance>('light')
  restore() {
    const appearance = storedText(APPEARANCE_KEY)
    if (appearance === 'light' || appearance === 'dark' || appearance === 'app') {
      this.exportAppearance = appearance
    }
    if (isDesktop) {
      void invoke<boolean>('has_pandoc')
        .catch(() => false)
        .then((found) => (this.pandoc = found))
    }
    void this.loadSnippets()
  }
  setPage(patch: Partial<PageSetup>) {
    this.kept.change((page) => ({ ...page, ...patch }))
  }
  setExportAppearance(appearance: ExportAppearance) {
    this.exportAppearance = appearance
    keep(APPEARANCE_KEY, appearance)
  }
  async loadSnippets() {
    if (!isNative) return
    const raw = await invoke<string>('read_snippets').catch(() => '{}')
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const usable = Object.fromEntries(
        Object.entries(parsed).filter(([, value]) => typeof value === 'string'),
      ) as Record<string, string>
      setSnippets(usable)
    } catch {
      setSnippets({})
    }
  }
}
export const choices = new Choices()
