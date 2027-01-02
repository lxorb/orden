export function surface(id: string): HTMLEmbedElement {
  const page = document.createElement('embed')
  page.type = 'application/x-chromium-surface-embed'
  page.tabIndex = -1
  Object.assign(page.dataset, { contentId: id, allowPinchZoom: '' })
  return page
}
