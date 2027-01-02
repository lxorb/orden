<script lang="ts">
  import { untrack } from 'svelte'
  import type { SvelteSet } from 'svelte/reactivity'
  import Answer from './Answer.svelte'
  import LiveAnswer from './LiveAnswer.svelte'
  import { answerHtml } from './drawn'
  import { chatPaths, citationLinks, followSaid, linkedFile } from './chat-parts'
  import { leadsOut } from './said-menu'
  import { joinPath } from '../../platform/src/api'
  import { followHref, opensLink } from '../../workspace/src/api'

  interface Props {
    text: string
    live: boolean
    root: string | null
    pictures: SvelteSet<string>
    citable?: number
    oncite?: (number: number, event: MouseEvent) => void
    onleave?: () => void
  }
  const { text, live, root, pictures, citable = 0, oncite, onleave }: Props = $props()
  function drawn(words: string): string {
    const html = answerHtml(citationLinks(words, citable), {
      resolveLink: ({ target }) => {
        const found = target ? linkedFile(target, root, 'wikilink') : null
        return found === null ? null : { href: found }
      },
      copy: 'Copy code',
      live,
      from: root ? joinPath(root, '') : '',
      shown: pictures,
    })
    return untrack(() => chatPaths(html, root))
  }
  const made = $derived({ html: drawn(text) })
  const html = $derived(made.html)
  function onfollow(event: MouseEvent) {
    if (!opensLink(event)) return
    const href = (event.target as Element | null)?.closest('a')?.getAttribute('href') ?? ''
    const cited = /^#cite-(\d+)$/.exec(href)
    if (cited || leadsOut(href)) {
      event.preventDefault()
      if (cited) {
        oncite?.(Number(cited[1]), event)
        return
      }
      onleave?.()
      followHref(href, event)
      return
    }
    followSaid(event, root, onleave)
  }
  const onpicture = (src: string) => pictures.add(src)
</script>

{#if live}
  <LiveAnswer {text} draw={drawn} {onfollow} {onpicture} />
{:else}
  <Answer {html} {onfollow} {onpicture} />
{/if}
