import type { ThemeSetting } from '../../theme/src/api'

export function rangeSetting(
  id: string,
  label: string,
  hint: string,
  min: number,
  max: number,
  initial: number,
  unit: string,
): ThemeSetting & { kind: 'range' } {
  return {
    id,
    label,
    hint,
    own: true,
    kind: 'range',
    min,
    max,
    step: 1,
    unit,
    initial,
    paint: () => ({}),
  }
}
