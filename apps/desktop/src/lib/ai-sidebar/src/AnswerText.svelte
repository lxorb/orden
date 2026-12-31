<script lang="ts">
  import { untrack } from 'svelte'
  import type { SvelteSet } from 'svelte/reactivity'
  import Answer from './Answer.svelte'
  import LiveAnswer from './LiveAnswer.svelte'
  import { answerHtml } from './drawn'
  import { chatPaths, citationLinks, followPath } from './chat-parts'
  import { inFront, jumpTo, leadsOut } from './said-menu'
  import { links } from '../../link-index/src/api'
  import { followHref, followNote, MIDDLE, opensLink } from '../../workspace/src/api'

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
    const from = untrack(inFront)
    const html = answerHtml(citationLinks(words, citable), {
      resolveLink: (link) => {
        const found = link.target ? links.targetOf(from, { kind: 'wikilink', target: link.target }) : null
        return found === null ? null : { href: found }
      },
      copy: 'Copy code',
      live,
      from,
      shown: pictures,
    })
    return untrack(() => chatPaths(html, root))
  }
  const made = $derived({ html: drawn(text) })
  const html = $derived(made.html)
  function onfollow(event: MouseEvent) {
    if (followPath(event, root)) {
      onleave?.()
      return
    }
    if (!opensLink(event)) return
    const anchor = (event.target as Element | null)?.closest('a')
    const href = anchor?.getAttribute('href')
    if (!anchor || !href) return
    event.preventDefault()
    if (href.startsWith('#')) {
      const cited = /^#cite-(\d+)$/.exec(href)
      if (cited) oncite?.(Number(cited[1]), event)
      return
    }
    const elsewhere = leadsOut(href)
    if (!elsewhere && event.button === MIDDLE && !anchor.classList.contains('wikilink')) return
    const from = inFront()
    onleave?.()
    if (elsewhere) followHref(href, event)
    else followNote(jumpTo(href), event, from)
  }
  const onpicture = (src: string) => pictures.add(src)
</script>

{#if live}
  <LiveAnswer {text} draw={drawn} {onfollow} {onpicture} />
{:else}
  <Answer {html} {onfollow} {onpicture} />
{/if}
