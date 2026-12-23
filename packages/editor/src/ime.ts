const IME_KEY_CODE = 229
export function imeTook(event: { key: string; keyCode?: number | undefined }): boolean {
  return event.key === 'Process' || (event.keyCode === IME_KEY_CODE && event.key !== 'Dead')
}
