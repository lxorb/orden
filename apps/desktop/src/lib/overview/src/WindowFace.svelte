<script lang="ts" module>
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read as a window is drawn, never rendered
  const drawnBefore = new Map<string, { key: string; html: string }>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read as a window is drawn, never rendered
  const picturedBefore = new Map<string, { key: string; svg: string }>()
</script>

<script lang="ts">
  import { links } from '../../link-index/src/api'
  import { picturesDrawn } from '../../platform/src/api'
  import { readingHtml, unreadableHtml } from '../../reading/src/api'
  import { trustsHtmlIn } from '../../sharing/src/api'
  import { noteBehind, protection } from '../../protect/src/api'
  import { TabMark } from '../../marks/src/api'
  import { theme } from '../../theme/src/api'
  import { portOf, webPages } from '@orden/contracts'
  import { workspace } from '../../workspace/src/api'
  import type { Tab } from '../../documents/src/api'
  import { TAB_KINDS } from '../../tab-kinds/src/api'
  import { drawInto, type Face } from './faces'
  import { scrolledBack } from './mirror'
  import { scrollbackOf, topOf } from './previews'
  import { later } from './later'

  const {
    tab,
    face,
    width,
    height,
    flying = false,
  }: {
    tab: Tab
    face: Face | null
    width: number
    height: number
    flying?: boolean
  } = $props()
  const how = $derived(TAB_KINDS[tab.kind].preview)
  const locked = $derived(protection.locked(noteBehind(tab)))
  const LINE_HIGH = 18
  const reading = $derived.by(() => {
    if (how !== 'reading' || locked) return null
    const text = topOf(tab.doc, tab.shown, Math.ceil(height / LINE_HIGH))
    const scheme = theme.current
    const trusted = trustsHtmlIn(tab.note)
    const locks = links.locksSeen()
    const pictures = picturesDrawn()
    return {
      text,
      scheme,
      trusted,
      key: `${locks}\u0000${String(pictures)}\u0000${scheme}\u0000${String(trusted)}\u0000${text}`,
    }
  })
  let awake = $state(false)
  later(() => (awake = true))
  let made = $state('')
  $effect(() => {
    const asked = reading
    if (!asked || !awake) return
    const known = drawnBefore.get(tab.id)
    if (known?.key === asked.key) {
      made = known.html
      return
    }
    let stale = false
    void readingHtml({ text: asked.text, path: tab.path }, asked.scheme, asked.trusted)
      .catch(() => unreadableHtml(asked.text))
      .then((html) => {
        drawnBefore.set(tab.id, { key: asked.key, html })
        if (!stale) made = html
      })
    return () => {
      stale = true
    }
  })
  let html = $state('')
  $effect.pre(() => {
    const now = made
    if (!flying && awake) html = now
  })
  const latestShot = $derived(how === 'photograph' ? (webPages().of(tab.id).shot ?? face?.shot ?? null) : null)
  let shot = $state<string | null>(null)
  $effect.pre(() => {
    const now = latestShot
    if (!flying && awake) shot = now
  })
  let decodedShot = $state<string | null>(null)
  let kept = $state.raw<Face | null>(null)
  $effect.pre(() => {
    const now = face
    if (!flying && awake) kept = now
  })
  let readScreen = $state.raw<{ text: string; cols: number } | null>(null)
  $effect(() => {
    if (how !== 'scrollback' || locked || !awake) return
    let stale = false
    void scrollbackOf(tab).then((one) => {
      if (!stale) readScreen = one
    })
    return () => {
      stale = true
    }
  })
  let screen = $state.raw<{ text: string; cols: number } | null>(null)
  $effect.pre(() => {
    const now = readScreen
    if (!flying && awake) screen = now
  })
  function drawn(node: HTMLElement, kept: Face) {
    const draw = (one: Face) => {
      if (one.html) drawInto(node, one.html)
      requestAnimationFrame(() => scrolledBack(node))
    }
    draw(kept)
    return { update: draw }
  }
  function decoded(node: HTMLImageElement, shot: string) {
    const decode = (one: string) => {
      const done = typeof node.decode === 'function' ? node.decode().then(() => one) : Promise.resolve(one)
      void done.then(
        (seen) => {
          if (seen === shot) decodedShot = seen
        },
        () => undefined,
      )
    }
    decode(shot)
    return { update: decode }
  }
  const whence = $derived.by(() => {
    if (tab.kind === 'web') {
      try {
        return new URL(webPages().of(tab.id).url ?? '').host
      } catch {
        return ''
      }
    }
    const path = tab.path ?? ''
    return path.slice(0, path.lastIndexOf('/')).replace(/^\//, '')
  })
  const pictured = $derived.by(() => {
    if (how !== 'picture' || locked) return null
    const camera = tab.camera ? { x: tab.camera.x, y: tab.camera.y, scale: tab.camera.scale } : null
    const wide = Math.round(width)
    const tall = Math.round(height)
    const scheme = theme.current
    return {
      camera,
      wide,
      tall,
      text: tab.doc,
      key: `${scheme}\u0000${String(wide)}x${String(tall)}\u0000${JSON.stringify(camera)}\u0000${tab.doc}`,
    }
  })
  let picture = $state('')
  $effect(() => {
    const asked = pictured
    if (!asked || !awake) return
    const known = picturedBefore.get(tab.id)
    if (known?.key === asked.key) {
      picture = known.svg
      return
    }
    const port = portOf('canvas.pictures')
    if (!port.ok) return
    const path = tab.path
    const root = workspace.spaces.find((one) => one.id === workspace.spaceOfTab(tab))?.root ?? null
    let stale = false
    const seen = asked.camera || tab.kind === 'pages' || !path ? Promise.resolve(asked.camera) : port.value.view(path)
    void seen
      .catch(() => null)
      .then((kept) =>
        port.value.svg({
          text: asked.text,
          name: tab.shown,
          path,
          root,
          note: path,
          look:
            tab.kind === 'pages'
              ? { kind: 'top', width: asked.wide, height: asked.tall }
              : { kind: 'camera', camera: kept, width: asked.wide, height: asked.tall },
        }),
      )
      .catch(() => null)
      .then((svg) => {
        picturedBefore.set(tab.id, { key: asked.key, svg: svg ?? '' })
        if (!stale) picture = svg ?? ''
      })
    return () => {
      stale = true
    }
  })
  let shownPicture = $state('')
  $effect.pre(() => {
    const now = picture
    if (!flying && awake) shownPicture = now
  })
</script>

{#snippet mark()}
  <div class="mark">
    <span class="big"><TabMark {tab} /></span>
    <span class="name">{tab.shown}</span>
    {#if whence}<span class="whence">{whence}</span>{/if}
  </div>
{/snippet}

<div class="face" style:width="{width}px" style:height="{height}px">
  {#if locked || how === 'mark'}
    {@render mark()}
  {:else if how === 'reading' && html}
    <div class="read">
      <div class="title" dir="auto"><span class="title-mark"><TabMark {tab} /></span>{tab.shown}</div>
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- the note's own words, rendered by the same renderer the reading view uses, under the same trust -->
      <article class="page orden-write">{@html html}</article>
    </div>
  {:else if how === 'picture' && shownPicture}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- the drawing as the plane module pictures it for embeds, its words escaped there -->
    <div class="picture">{@html shownPicture}</div>
  {:else if how === 'scrollback' && screen}
    <pre class="screen">{screen.text}</pre>
  {:else if how === 'photograph' && shot}
    {@render mark()}
    <img class="shot" class:is-drawn={decodedShot === shot} src={shot} alt="" draggable="false" use:decoded={shot} />
  {:else if kept?.html}
    <div
      class="kept"
      style:width="{kept.w}px"
      style:height="{Math.max(kept.h, (kept.w * height) / Math.max(width, 1))}px"
      style:scale={width / Math.max(kept.w, 1)}
      use:drawn={kept}
    ></div>
  {:else}
    {@render mark()}
  {/if}
</div>

<style>
  .face {
    position: relative;
    overflow: hidden;
    background: var(--bg);
    pointer-events: none;
  }
  .read {
    height: 100%;
    overflow: hidden;
    padding: var(--space-4) var(--space-5) 0;
    mask-image: linear-gradient(to bottom, #000 calc(100% - var(--space-7)), transparent);
  }
  .picture {
    height: 100%;
  }
  .picture > :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .title {
    display: -webkit-box;
    margin: 0 0 var(--space-3);
    overflow: hidden;
    color: var(--text-strong);
    font-size: calc(1.45 * var(--text-base));
    font-weight: var(--weight-strong);
    line-height: 1.25;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .title-mark {
    display: inline-flex;
    margin-inline-end: var(--space-2);
    color: var(--muted);
    font-size: var(--text-base);
    vertical-align: middle;
  }
  .page:global(:is(#write, .orden-write)) {
    max-width: none;
    margin: 0;
    padding: 0;
  }
  .page:global(:is(#write, .orden-write)) :global(:is(h1, h2, h3, h4, h5, h6)) {
    margin: 0.8em 0 0.3em;
    font-size: 1.15em;
  }
  .page:global(:is(#write, .orden-write)) > :global(:first-child) {
    margin-top: 0;
  }
  .kept {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
    overflow: hidden;
  }
  .kept > :global(*) {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
  }
  .screen {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    height: 100%;
    margin: 0;
    padding: var(--space-3) var(--space-4);
    overflow: hidden;
    color: var(--text);
    font-family: var(--font-mono);
    font-size: var(--text-row);
    line-height: 1.35;
    white-space: pre;
  }
  .shot {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0;
    object-fit: cover;
    object-position: top;
  }
  .shot.is-drawn {
    opacity: 1;
  }
  .mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    height: 100%;
    color: var(--muted);
    font-size: calc(2.4 * var(--text-base));
  }
  .big {
    display: flex;
    scale: 4;
    margin-bottom: var(--space-6);
  }
  .whence {
    max-width: 80%;
    overflow: hidden;
    color: var(--faint, var(--muted));
    font-size: calc(1.5 * var(--text-base));
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    max-width: 80%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
