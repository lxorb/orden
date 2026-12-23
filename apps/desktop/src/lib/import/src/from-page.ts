import { htmlToMarkdown } from '@orden/markdown/from-html'

export const pageMarkdown = (html: string): string =>
  htmlToMarkdown(html, { fileTargets: true, appTargets: true, mediaLinks: true, plainTasks: true })
