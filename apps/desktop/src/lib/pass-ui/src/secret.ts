export function secret(label: string, autocomplete: 'off' | 'current-password' | 'new-password', kind = 'is-value') {
  return {
    class: `orden-field ${kind}`,
    type: 'password',
    autocomplete,
    placeholder: label,
    'aria-label': label,
  } as const
}
