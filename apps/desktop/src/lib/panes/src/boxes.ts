export function paneAround(node: Element | null | undefined): { id: string; box: HTMLElement } | null {
  const box = node?.closest<HTMLElement>('[data-pane]')
  const id = box?.dataset.pane
  return box && id ? { id, box } : null
}
export function boxOfPane(id: string): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>('[data-pane]')].find((one) => one.dataset.pane === id) ?? null
}
