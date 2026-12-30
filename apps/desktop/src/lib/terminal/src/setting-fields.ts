import type { SettingField } from '@orden/contracts'
import { shellName, shells, SIZES } from './shells.svelte'

export function terminalFields(): SettingField[] {
  void shells.ask()
  return [
    {
      kind: 'select',
      key: 'general.shell',
      open: true,
      label: 'Shell',
      options: shells.list.map((one) => ({ value: one.id, label: shellName(one) })),
      get: () => shells.chosen?.id ?? '',
      set: (id) => shells.choose(id),
    },
    {
      kind: 'slider',
      key: 'general.terminalTextSize',
      label: 'Text size',
      min: SIZES.least,
      max: SIZES.most,
      step: 1,
      unit: 'px',
      initial: SIZES.initial,
      get: () => shells.size,
      set: (size) => shells.setSize(size),
    },
    {
      kind: 'switch',
      key: 'general.terminalThemed',
      label: 'Colours follow the theme',
      hint: 'Paints terminals in the theme’s colours; off keeps one fixed palette.',
      words: ['colour', 'color', 'palette', 'ansi', 'theme', 'dark', 'light'],
      initial: true,
      get: () => shells.themed.on,
      set: (on) => shells.themed.set(on),
    },
    {
      kind: 'switch',
      key: 'general.restoreTerminalHistory',
      label: 'Restore history',
      hint: 'Brings back what each terminal showed after Orden restarts; off forgets it on quit.',
      words: ['scrollback', 'session', 'restart', 'privacy'],
      initial: true,
      get: () => shells.restoring,
      set: (on) => shells.setRestoring(on),
    },
  ]
}
