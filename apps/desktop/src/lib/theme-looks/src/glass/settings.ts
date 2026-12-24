import { theme, type ThemeSetting } from '../../../theme/src/api'
import { rangeSetting, switchSetting, valuesOf } from '../translucent-settings'
import { ACCENT_PAIR, DAWN, isOwn, ownOf, PAIRS, shownOf, swatchOf } from './pairs'

export function glassSettings(): ThemeSetting[] {
  return [
    switchSetting('follow', 'Follow the page', 'The frame takes its colour from what is open.'),
    rangeSetting('tint', 'Tint', 'How strongly the frame is coloured.', 100, 100),
    {
      id: 'pair',
      label: 'Tint colour',
      hint: 'The colours the frame takes where nothing open has a colour of its own.',
      own: true,
      kind: 'colour',
      initial: DAWN.id,
      options: [
        ...PAIRS.map((pair) => ({
          value: pair.id,
          name: pair.name,
          dark: swatchOf(pair, 'dark'),
          light: swatchOf(pair, 'light'),
        })),
        { value: ACCENT_PAIR, name: 'Accent', dark: 'var(--accent)', light: 'var(--accent)' },
      ],
      pair: {
        accepts: isOwn,
        colours: (held, scheme) => shownOf(held, scheme, theme.accent),
        of: ownOf,
      },
      paint: () => ({}),
    },
    switchSetting('tab', 'Coloured tab', 'A web tab takes the colour of its page.'),
  ]
}
export function glassValues() {
  const { follow, tint, pair, tab } = valuesOf('glass', glassSettings())
  return { follow: follow === true, strength: Number(tint) / 100, pair, tab: tab === true }
}
