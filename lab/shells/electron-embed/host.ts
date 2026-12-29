import type { PageId } from '../../ui/host.ts'
import { hostOf, lab } from '../electron/host.ts'

const tags = new Map<PageId, HTMLEmbedElement>()

export const host = hostOf({
  start: () => {
    const heed = () => {
      const active = document.activeElement
      lab.tell('focused', [...tags].find(([, tag]) => tag === active)?.[0] ?? null)
    }
    document.addEventListener('focusin', heed)
    document.addEventListener('focusout', () => setTimeout(heed))
  },
  mount: (id, element) => {
    const tag = document.createElement('embed')
    tag.tabIndex = 0
    tag.style.cssText = 'display:block;width:100%;height:100%;border:0;outline:0'
    tags.set(id, tag)
    element.append(tag)
    void lab.call('token', id).then((token) => {
      tag.setAttribute('data-content-id', token)
      tag.setAttribute('type', 'application/x-chromium-surface-embed')
    })
  },
  close: (id) => {
    tags.get(id)?.remove()
    tags.delete(id)
  },
  focus: (id) => tags.get(id)?.focus(),
  element: (id) => tags.get(id),
})
