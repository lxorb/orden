<script lang="ts">
  import { untrack } from 'svelte'
  import type { SvelteSet } from 'svelte/reactivity'
  import Answer from './Answer.svelte'
  import LiveAnswer from './LiveAnswer.svelte'
  import { answerHtml } from './drawn'
  import { chatPaths, citationLinks, followPath, pathMenu } from './chat-parts'
  import { HERE } from '@orden/contracts'
  import { links } from '../../link-index/src/api'
  import { placeOf } from '../../sharing/src/api'
  import { followHref, followNote, MIDDLE, opensLink, workspace } from '../../workspace/src/api'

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
  const front = () => (workspace.panelTab ? placeOf(workspace.panelTab.note) : HERE)
  function drawn(words: string): string {
    const from = untrack(front)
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
    const elsewhere = /^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('//')
    if (!elsewhere && event.button === MIDDLE && !anchor.classList.contains('wikilink')) return
    const from = front()
    onleave?.()
    if (elsewhere) followHref(href, event)
    else followNote({ path: href, target: href, heading: null, block: null, page: null }, event, from)
  }
  const onmenu = (event: MouseEvent) => void pathMenu(event, root)
  const onpicture = (src: string) => pictures.add(src)
</script>

{#if live}
  <LiveAnswer {text} draw={drawn} {onfollow} {onmenu} {onpicture} />
{:else}
  <Answer {html} {onfollow} {onmenu} {onpicture} />
{/if}
