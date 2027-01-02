import { renderMarkdown } from '@orden/markdown'
import { eachMedia, escapeAll } from '@orden/markdown/html'

const DATA_IMAGE = /^data:image\//i
export const noteHtml = (note: string): string =>
  eachMedia(renderMarkdown(note, { escapeHtml: true, footnotes: true }), (tag, said) => {
    const src = said.get('src')?.text ?? ''
    if (DATA_IMAGE.test(src)) return tag
    const words = [said.get('alt')?.text, said.get('title')?.text].find(Boolean) ?? src
    return `<a href="${escapeAll(src)}" rel="noopener noreferrer nofollow">${escapeAll(words)}</a>`
  })
