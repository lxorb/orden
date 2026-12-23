import { DEFAULT_PAGE_SETUP, ORIENTATIONS, PAPER_SIZES } from '@orden/contracts'
import { choices } from '../../modes/src/api'
import type { Field } from './fields'
import { labelled } from './held'

const page = <K extends keyof typeof choices.page>(key: K) => ({
  initial: DEFAULT_PAGE_SETUP[key],
  get: () => choices.page[key],
  set: (value: string) => choices.setPage({ [key]: value as never }),
})

export function exportFields(): Field[] {
  return [
    {
      kind: 'select',
      key: 'export.paper',
      label: 'Paper',
      hint: 'The paper size of a PDF or a print.',
      options: PAPER_SIZES.map((size) => ({ value: size, label: size })),
      ...page('paper'),
    },
    {
      kind: 'select',
      key: 'export.orientation',
      label: 'Orientation',
      hint: 'Whether pages are upright or on their side.',
      options: ORIENTATIONS.map((one) => ({ value: one, label: one })),
      ...page('orientation'),
    },
    {
      kind: 'text',
      key: 'export.margin',
      label: 'Margin',
      hint: 'The space around the edge of each page, such as 20mm or 1in.',
      placeholder: DEFAULT_PAGE_SETUP.margin,
      ...page('margin'),
    },
    {
      kind: 'text',
      key: 'export.header',
      label: 'Header',
      hint: 'Text at the top of every page; ${title}, ${date} and ${year} are filled in.',
      placeholder: '${title}',
      ...page('header'),
    },
    {
      kind: 'text',
      key: 'export.footer',
      label: 'Footer',
      hint: 'Text at the bottom of every page; ${title}, ${date} and ${year} are filled in.',
      placeholder: '${date}',
      ...page('footer'),
    },
    {
      kind: 'select',
      key: 'export.appearance',
      label: 'Appearance',
      hint: 'Whether an export is light, dark, or as the app is now.',
      options: labelled({ light: 'Light', dark: 'Dark', app: 'Match the app' }),
      initial: 'light',
      get: () => choices.exportAppearance,
      set: (value) => choices.setExportAppearance(value as never),
    },
  ]
}
