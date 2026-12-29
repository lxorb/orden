import type { PageId } from '../../ui/host.ts'
import { hostOf, lab } from '../electron/host.ts'

const tags = new Map<PageId, HTMLElement>()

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
    const tag = document.createElement('webview')
    tag.setAttribute('allowpopups', '')
    tag.setAttribute('src', `about:blank#${encodeURIComponent(id)}`)
    tag.style.cssText = 'display:flex;width:100%;height:100%'
    tags.set(id, tag)
    element.append(tag)
  },
  close: (id) => {
    tags.get(id)?.remove()
    tags.delete(id)
  },
  focus: (id) => tags.get(id)?.focus(),
  element: (id) => tags.get(id),
})
