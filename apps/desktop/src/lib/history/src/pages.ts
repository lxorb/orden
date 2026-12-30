import { frontMatter, frontMatterBlock } from '@orden/markdown/front-matter'

function propertiesDrawn(text: string): string {
  const block = frontMatterBlock(text)
  if (!block) return text
  return `${text.slice(0, block.to)}\n~~~~~~yaml\n${frontMatter(text)}\n~~~~~~\n\n${text.slice(block.to)}`
}
export function pagesOf(was: string | null, is: string): [was: string | null, is: string] {
  if (was === null || frontMatter(was) === frontMatter(is)) return [was, is]
  return [propertiesDrawn(was), propertiesDrawn(is)]
}
