export function secret(label: string, autocomplete: 'off' | 'current-password' | 'new-password') {
  return {
    type: 'password',
    autocomplete,
    placeholder: label,
    'aria-label': label,
  } as const
}
