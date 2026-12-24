const ROLES = ['button', 'tab', 'menuitem', 'switch', 'checkbox', 'radio', 'slider']
const TYPES = ['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file']
const PRESSED_THROUGH = [
  'button, a[href], summary, select',
  ...ROLES.map((one) => `[role="${one}"]`),
  ...TYPES.map((one) => `input[type="${one}"]`),
].join(', ')
export function adrift(at: Element | null): boolean {
  return !at || at === document.body || at === document.documentElement || !at.isConnected
}
export function pressedThrough(at: Element): boolean {
  return at.matches(PRESSED_THROUGH)
}
