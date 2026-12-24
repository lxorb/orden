<script lang="ts">
  import { protection } from '../../protect/src/api'
  import { unawaited, webPages, type Entry, type OpenHow } from '@orden/contracts'
  import {
    keyElsewhere,
    staysOn,
    carried,
    carriedNothing,
    carry,
    dropOver,
    isBookmarkDrag,
    landing,
    type Lifting,
    listenOver,
    longPress,
    overlays,
    retried,
    roving,
    SharedMark,
    touchLift,
    Twist,
    viewport,
    quietly,
  } from '../../ui-kit/src/api'
  import { tick, untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { on } from 'svelte/events'
  import { door } from '@orden/markdown/door'
  import { fileMark, FileMark } from '../../marks/src/api'
  import type { FileMark as Mark } from '@orden/contracts'
  import { hiddenKinds } from '../../gates/src/api'
  import {
    dropTarget,
    folderFor,
    folderNote,
    folderNotePath,
    folderOfNote,
    nestedIn,
    flatRows,
    heldRows,
    rowIndex,
    standsOpen,
    type FlatRow,
    rowIds,
    type TreeHost,
  } from '../../tree/src/api'
  import {
    focusList,
    dropOnList,
    fileClipboard,
    listMotion,
    workspace,
    howFor,
    middleOpens,
    tabAsk,
    onTwist,
    treeStep,
    TREE_MOVES,
  } from '../../workspace/src/api'
  import NameField from './NameField.svelte'
  import { extensionOf, rowName, folderOf, samePath, dur } from '../../platform/src/api'
  import { LOCK_MARK, canWriteAt, hasOwnLink } from '../../sharing/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { syncMark } from '../../surfaces/src/api'
  import {
    autoScrollBy,
    heightOf,
    offsetOf,
    type Fold,
    type Rows,
    slotsFor,
    windowFor,
    ListView,
    tokenFloor,
    tokenRow,
  } from '../../windows/src/api'
  import { spaceDropping } from '../../tab-strip/src/api'
  import { inside } from '../../panes/src/api'
  import { keptAway } from '../../away/src/api'
  import { rowMenus } from '../../row-menu/src/api'
  import { ownTree } from './own-tree'
  import { indexed, inSight, settle } from './tree-settle'

  const { tree, host = ownTree }: { tree: Entry; host?: TreeHost } = $props()
  const OVERSCAN = 6
  const FOLDING = 190
  interface Laid {
    rows: FlatRow[]
    ids: string[]
  }
  let wrong = $state(false)
  const isOpen = (path: string) => host.isExpanded(path)
  const live = $derived(flatRows(tree, isOpen))
  let folding = $state.raw<{ fold: Fold; keep: FlatRow[] | null } | null>(null)
  const fold = $derived(folding?.fold ?? null)
  const flat = $derived(folding?.keep ?? live)
  const at = $derived(rowIndex(flat))
  const ids = $derived(flat.map((row) => rowIds.idOf(row.entry.path)))
  const atId = $derived(indexed(ids))
  let load = $state.raw<{ path: string; paths: readonly string[] } | null>(null)
  const carrying = $derived(load?.paths ?? [])
  let list = $state<HTMLUListElement>()
  const where = new ListView()
  const rowOf = () => tokenRow(viewport.touch)
  const rowHeight = $derived(where.row || tokenFloor(viewport.touch))
  $effect(() => {
    where.refresh(tokenRow(viewport.touch))
  })
  let standing = $state<string | null>(null)
  let reaching = $state<string | null>(null)
  let keyedOn = false
  let shown: Laid = { rows: [], ids: [] }
  $effect(() => {
    const was = shown
    shown = { rows: flat, ids }
    if (standing === null || atId.has(standing)) return
    untrack(() => {
      const stoodAt = was.ids.indexOf(standing ?? '')
      const stood = was.rows[stoodAt]?.entry.path ?? ''
      standing = null
      const next = flat[at.get(stood) ?? Math.min(stoodAt, flat.length - 1)]
      const nowhere = keyedOn || document.activeElement === null || document.activeElement === document.body
      keyedOn = false
      if (!nowhere) return
      if (!next) void tick().then(standOnList)
      else if (host.rootHolding(next.entry.path) === host.rootHolding(stood)) stand(next.entry.path, true)
    })
  })
  const naming = $derived(workspace.naming?.path)
  const pinned = $derived(
    [at.get(naming ?? ''), at.get(load?.path ?? ''), atId.get(standing ?? ''), atId.get(reaching ?? '')].filter(
      (one) => one !== undefined,
    ),
  )
  const rows = $derived<Rows>({
    count: flat.length,
    height: rowHeight,
    top: where.top,
    room: where.room,
    overscan: OVERSCAN,
    fold,
    pinned,
  })
  const view = $derived(windowFor(rows))
  interface Drawn {
    row: FlatRow
    index: number
    away: boolean
    id: string
  }
  const drawn = $derived.by(() => {
    const { first, last, skip, pinned } = view
    const near = Array.from({ length: last - first + 1 }, (_, i) => first + i)
    const inView = skip ? near.filter((index) => index < skip.from || index > skip.to) : near
    return [...inView, ...pinned]
      .sort((one, other) => one - other)
      .flatMap((index): Drawn[] => {
        const row = flat[index]
        return row ? [{ row, index, away: pinned.includes(index), id: ids[index] ?? row.entry.path }] : []
      })
  })
  const lastSlots = { held: new Map<string, number>() }
  const slots = $derived.by(
    () =>
      (lastSlots.held = slotsFor(
        lastSlots.held,
        drawn.map((one) => one.id),
      )),
  )
  function pick(event: MouseEvent, { path }: Entry) {
    const ask = tabAsk(event)
    if (ask !== 'plain') void host.openRow(path, howFor(ask))
    else if (event.altKey) host.toggleSelect(path)
    else if (event.shiftKey) host.selectRange(path)
    else {
      host.select(path)
      void host.openRow(path, { preview: true })
    }
  }
  const rowOn = ({ target }: Event) =>
    (target instanceof Element ? target.closest<HTMLElement>('.row')?.dataset.path : null) ?? null
  async function reach(index: number): Promise<HTMLElement | null> {
    const row = flat[index]
    if (!row) return null
    reaching = ids[index] ?? null
    await tick()
    const line = list?.querySelector(`li[data-row="${index}"]`)
    line?.scrollIntoView({ block: 'nearest' })
    where.refresh()
    return line?.querySelector<HTMLElement>('.row[data-path]') ?? null
  }
  function standOnList() {
    if (!focusList() && list) {
      list.tabIndex = -1
      list.focus()
    }
    if (document.activeElement) staysOn(document.activeElement)
  }
  function stand(path: string, stays = false) {
    if (!stays || !host.selection.some((one) => at.has(one))) host.select(path)
    const index = at.get(path)
    if (index === undefined) return
    void reach(index).then((row) => {
      row?.focus()
      if (row && stays) staysOn(row)
    })
  }
  const walkKey = (event: KeyboardEvent) => TREE_MOVES.find(([id]) => shortcuts.pressed(id, event))?.[1] ?? null
  interface Keyed {
    on: string[]
    needs?: 'row' | 'writing' | 'both'
    run: (at: { here: string; rows: string[]; into: string }) => unknown
  }
  const KEYS: Keyed[] = [
    { on: ['tree.select-all'], run: () => workspace.selectAll() },
    { on: ['tree.delete', 'tree.delete.alt'], run: () => removePicked(workspace.selection) },
    { on: ['fixed.copy'], run: ({ rows }) => fileClipboard.hold(rows, false) },
    { on: ['fixed.cut'], needs: 'writing', run: ({ rows }) => fileClipboard.hold(rows, true) },
    { on: ['fixed.paste'], needs: 'writing', run: ({ into }) => fileClipboard.paste(into) },
    { on: ['edit.undo'], run: () => workspace.undoFileAction() },
    { on: ['edit.redo', 'edit.redo.alt'], run: () => workspace.redoFileAction() },
    { on: ['tree.duplicate'], needs: 'writing', run: ({ rows }) => workspace.duplicateMany(rows) },
    {
      on: ['app.new'],
      needs: 'writing',
      run: ({ into }) => (hiddenKinds.offers('note') ? workspace.createNote(into) : null),
    },
    { on: ['tree.extend-down'], needs: 'row', run: ({ here }) => stretch(here, 1) },
    { on: ['tree.extend-up'], needs: 'row', run: ({ here }) => stretch(here, -1) },
    { on: ['tree.toggle'], needs: 'row', run: ({ here }) => workspace.toggleSelect(here) },
    { on: ['tree.rename'], needs: 'both', run: ({ here }) => workspace.startRenaming(here) },
    { on: ['tree.move-up'], needs: 'row', run: ({ here }) => liftCode().then((code) => code.moveInOrder(here, -1)) },
    { on: ['tree.move-down'], needs: 'row', run: ({ here }) => liftCode().then((code) => code.moveInOrder(here, 1)) },
  ]
  function onKey(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (event.target instanceof HTMLInputElement || keyElsewhere(event, event.currentTarget) || !host.own) return
    const key = KEYS.find(({ on }) => on.some((id) => shortcuts.pressed(id, event)))
    const here = rowOn(event)
    const entry = here === null ? null : entryFor(here)
    const into = entry?.is_dir === false ? folderOf(entry.path) : (entry?.path ?? workspace.activeSpace?.root)
    const onRow = key?.needs === 'row' || key?.needs === 'both'
    if (!key || into === undefined || (onRow && here === null)) return
    event.preventDefault()
    if (key.needs === 'both' ? !canWriteAt(here ?? '') : key.needs === 'writing' && !canWriteAt(into)) return
    const rows = workspace.selection.length ? workspace.selection : here === null ? [] : [here]
    void key.run({ here: here ?? '', rows, into })
  }
  async function removePicked(going: string[]) {
    if (!going.length || !going.every((path) => canWriteAt(path))) return
    keyedOn = true
    const kept = going.filter((path) => workspace.keepsArchived(path))
    const one = await rowMenus()
    unawaited(one.removeAsking(going))
    if (kept.length) unawaited(one.refuseDeleting(kept))
  }
  function stretch(here: string, step: number) {
    const index = (at.get(here) ?? NaN) + step
    const next = flat[index]
    if (!next) return
    host.extendSelection(here, next.entry.path)
    void reach(index).then((row) => row?.focus())
  }
  function sideways(key: string, { dataset: { path } }: HTMLElement): boolean {
    if (path === undefined || (key !== 'ArrowRight' && key !== 'ArrowLeft')) return false
    const rows = live.map(({ entry }) => ({
      path: entry.path,
      folder: entry.is_dir,
      open: standsOpen(entry, isOpen),
    }))
    const step = treeStep(key, rows, path)
    if (step?.do === 'stand') stand(step.path)
    else if (step) host.toggleFolder(step.path)
    return !!step
  }
  function openByKey({ dataset: { path } }: HTMLElement, how?: OpenHow) {
    if (path !== undefined) void host.openRow(path, how)
  }
  function leaveList(): boolean {
    if (!host.selection.length) return false
    host.clearSelection()
    return true
  }
  function nameToEdit(entry: Entry): string {
    if (workspace.naming?.making) return ''
    const name = labelOf(entry)
    return workspace.naming?.appending ? `${name} ` : name
  }
  function markOf(entry: Entry, own: Entry | null): Mark {
    const mark = own ? fileMark(own.name) : entry.is_dir ? 'file' : fileMark(entry.name)
    if (host.own) return mark
    if (entry.paper) return 'pdf'
    if (entry.is_dir && !own) return entry.children.length ? 'folder' : 'file'
    if (mark !== 'note' || !host.look?.(markPath(entry, own))?.bare) return mark
    return own && nestedIn(entry).length ? 'folder' : 'file'
  }
  const labelOf = (entry: Entry) => rowName(entry.name, entry.is_dir)
  const markPath = (entry: Entry, own: Entry | null) => own?.path ?? entry.path
  function startDrag(event: DragEvent, path: string) {
    if (!host.own) return
    const paths = workspace.dragPayload(path)
    carry(event.dataTransfer, paths)
    load = { path, paths }
    void liftCode()
    workspace.panes.dragged({ tabId: null }, endDrag)
    void spaceDropping().then((drop) => drop.followTreeDrag(paths))
    webPages().carryIn(paths)
  }
  function endDrag() {
    workspace.panes.dropped()
    webPages().carriedIn()
    carriedNothing()
    letGo()
  }
  function letGo() {
    lift?.letGo()
    load = null
    rollAt(null)
  }
  const cloudMark = retried(() => import('./CloudMark.svelte'))
  let lift = $state.raw<typeof import('./tree-lift') | null>(null)
  const liftCode = door(() => import('./tree-lift').then((code) => (lift = code)))
  $effect(() => {
    if (host.own) void liftCode()
  })
  const entryFor = (path: string): Entry | null => flat[at.get(path) ?? -1]?.entry ?? null
  const held = {
    rows: () => list?.querySelectorAll<HTMLElement>('.row[data-path]') ?? [],
    entryFor,
    carrying: () => carrying,
    edge: rollAt,
    box: () => where.box,
  }
  const lifting = ({ path }: Entry): Lifting => ({
    upright: true,
    start: () => {
      if (host.own && lift) load = { path, paths: workspace.dragPayload(path) }
      return load !== null
    },
    over: (x, y, under) => lift?.liftedOver(held, x, y, under),
    land: () => {
      lift?.liftLanded(held)
      letGo()
    },
    cancel: letGo,
  })
  $effect(() => letGo)
  $effect(() => {
    if (!host.own) return
    listMotion.before = () => new Set([...held.rows()].map((row) => row.dataset.path ?? ''))
    listMotion.after = (was) => {
      if (was) void liftCode().then((code) => code.arrive(held, was))
    }
    return () => {
      listMotion.before = () => null
      listMotion.after = () => undefined
    }
  })
  function nesting(entry: Entry): boolean {
    return dropTarget.lit(entry.is_dir ? entry.path : folderFor(entry.path))
  }
  function overRow(event: DragEvent & { currentTarget: HTMLElement }, entry: Entry) {
    const how = landing(event, shortcuts.platform)
    if (!how || !host.own) return
    const ordering = how === 'move' && !isBookmarkDrag(event.dataTransfer)
    if (!lift?.aimOver(held, event.currentTarget, event.clientY, entry, { how, paths: carried(), ordering })) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = how
  }
  function stillInside(event: DragEvent): boolean {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return inside(box, event.clientX, event.clientY)
  }
  function drop(event: DragEvent & { currentTarget: HTMLElement }, entry: Entry) {
    if (!host.own) return
    event.preventDefault()
    if (!lift) return
    lift.aimNowhere()
    if (workspace.arranged.dragging) {
      workspace.arranged.drop()
      load = null
      return
    }
    dropOnList(event, lift.aimed(event.currentTarget, event.clientY, entry))
  }
  function showRowMenu(event: MouseEvent, entry: Entry, title: string) {
    event.preventDefault()
    event.stopPropagation()
    host.showMenu(event, entry, title)
  }
  $effect(() => {
    const ul = list
    if (!ul) return
    const root = host.root
    const stop = where.follow(ul, rowOf, (box) => {
      if (root !== undefined) host.setListAt(root, box.scrollTop)
    })
    const box = where.box
    if (!box) return stop
    const at = root === undefined ? null : untrack(() => host.listAt(root))
    if (at !== null) {
      box.scrollTop = at
      where.refresh()
    }
    const heard = [
      listenOver(box, onDragOver),
      on(box, 'dragleave', offList),
      on(box, 'drop', () => rollAt(null)),
      on(box, 'dragend', () => rollAt(null)),
    ]
    return () => {
      stop?.()
      for (const unheard of heard) unheard()
      rollAt(null)
    }
  })
  let edgeAt: number | null = null
  let rolling = 0
  function rollAt(at: number | null) {
    edgeAt = at
    cancelAnimationFrame(rolling)
    if (at !== null) rolling = requestAnimationFrame(roll)
  }
  function roll() {
    const box = where.box
    if (!box || edgeAt === null) return
    const step = autoScrollBy(edgeAt, box.clientHeight, rowHeight, rowHeight / 2)
    if (step !== 0) box.scrollTop += step
    rolling = requestAnimationFrame(roll)
  }
  function onDragOver(event: DragEvent) {
    const box = where.box
    if (box && landing(event, shortcuts.platform)) rollAt(event.clientY - box.getBoundingClientRect().top)
  }
  function offList(event: DragEvent) {
    const box = where.box
    if (!box || !inside(box.getBoundingClientRect(), event.clientX, event.clientY)) rollAt(null)
  }
  let laid: Laid = { rows: [], ids: [] }
  $effect.pre(() => {
    const was = laid
    const now = { rows: live, ids: live.map((one) => rowIds.idOf(one.entry.path)) }
    laid = now
    untrack(() => {
      keepFocus()
      if (!twisted(was, now)) settleRows(was.ids, now.ids)
    })
  })
  let sliding = 0
  $effect(() => () => cancelAnimationFrame(sliding))
  function twisted(was: Laid, now: Laid): boolean {
    const opening = now.ids.length > was.ids.length
    const [fewer, more] = opening ? [was, now] : [now, was]
    const many = more.ids.length - fewer.ids.length
    const from = many ? more.ids.findIndex((id, index) => id !== fewer.ids[index]) : 0
    const twist = more.rows[from - 1]?.entry
    if (!twist?.is_dir || host.isExpanded(twist.path) !== opening || heldRows(twist, isOpen) !== many) return false
    if (fewer.ids.slice(from).some((id, index) => id !== more.ids[from + many + index])) return false
    const keep = opening ? null : was.rows
    const began = performance.now()
    const step = () => {
      const along = (performance.now() - began) / dur(FOLDING)
      const grown = many * (opening ? cubicOut(along) : 1 - cubicOut(along))
      folding = along < 1 ? { fold: { at: from - 1, rows: many, grown }, keep } : null
      if (folding) sliding = requestAnimationFrame(step)
    }
    cancelAnimationFrame(sliding)
    step()
    return true
  }
  function keepFocus() {
    const had = document.activeElement
    if (!(had instanceof HTMLElement) || !list?.contains(had)) return
    void tick().then(() => {
      const now = document.activeElement
      if (!had.isConnected || now === had || (now !== null && now !== document.body)) return
      had.focus({ preventScroll: true })
    })
  }
  function settleRows(was: string[], now: string[]) {
    const box = where.box
    if (!list || !box || folding !== null || !samePath(host.root, listed)) return
    const held = carrying.length || workspace.arranged.dragging ? carrying : null
    settle(was, now, { list, box, held, row: rowHeight, top: where.top, refresh: () => where.refresh() })
  }
  const rowOfNote = (note: string) => at.get(note) ?? at.get(folderOfNote([{ root: host.root ?? '' }], note) ?? '')
  const seenAs = (path: string | null) => ({ path, id: path === null ? undefined : rowIds.peek(path) })
  let seen: ReturnType<typeof seenAs> | null = null
  let listed = untrack(() => host.root)
  $effect.pre(() => {
    const root = host.root
    if (root === listed) return
    listed = root
    standing = null
    reaching = null
    wrong = false
    seen = seenAs(untrack(() => host.active))
  })
  $effect(() => {
    const note = host.active
    if (note === (seen?.path ?? null)) return
    const was = seen
    seen = seenAs(note)
    if (!was || (was.id !== undefined && seen.id === was.id)) return
    const index = note === null ? undefined : rowOfNote(note)
    const row = flat[index ?? -1]
    if (!row || !host.isSelected(row.entry.path)) host.clearSelection()
    if (index === undefined || untrack(() => inSight(index, rows))) return
    requestAnimationFrame(() => void reach(index))
  })
  $effect(() => {
    const asked = workspace.revealing
    if (asked === null) return
    const index = rowOfNote(asked)
    if (index === undefined) return
    workspace.revealing = null
    void reach(index)
  })
  $effect(() => {
    const index = naming === undefined ? undefined : untrack(() => at.get(naming))
    if (index !== undefined) untrack(() => void reach(index))
  })
  function onFocus(event: FocusEvent) {
    standing = ids[at.get(rowOn(event) ?? '') ?? -1] ?? null
    keyedOn = false
  }
  function movedOn() {
    if (!keyedOn || overlays.depth > 0) return
    keyedOn = false
    if (!list?.contains(document.activeElement)) standing = null
  }
  function onBlur(event: FocusEvent) {
    const to = event.relatedTarget
    if (to instanceof Node && list?.contains(to)) return
    if (keyedOn) return
    const from = event.target
    if (to === null && from instanceof Node) {
      queueMicrotask(() => {
        if (from.isConnected && !list?.contains(document.activeElement)) standing = null
      })
      return
    }
    standing = null
  }
</script>

{#snippet label(text: string)}<span class="orden-row-label" dir="auto">{text}</span>{/snippet}

<svelte:window onkeydowncapture={movedOn} onpointerdowncapture={movedOn} />

<ul
  bind:this={list}
  role="tree"
  aria-label="Files"
  aria-multiselectable="true"
  onkeydown={onKey}
  onfocusin={onFocus}
  onfocusout={onBlur}
  use:roving={{
    rows: '.row',
    keyOf: walkKey,
    sideways,
    open: (row) => openByKey(row),
    peek: (row) => {
      openByKey(row, { preview: true })
      row.focus()
    },
    menu: (row, to) => {
      keyedOn = true
      row.dispatchEvent(to)
    },
    leave: leaveList,
    long: {
      count: () => flat.length,
      indexOf: (row) => at.get(row.dataset.path ?? '') ?? -1,
      labels: () => flat.map((one) => labelOf(one.entry)),
      reach,
    },
  }}
>
  <li class="gap" style:height="{view.above}px" aria-hidden="true"></li>

  {#each drawn as one (slots.get(one.id) ?? one.id)}
    {@render line(one)}
  {/each}

  <li class="gap" style:height="{view.below}px" aria-hidden="true"></li>
</ul>

{#snippet line(one: Drawn)}
  {@const cut = fold === null || one.away ? rowHeight : heightOf(one.index, rows)}
  <li
    data-row={one.index}
    data-id={one.id}
    class:away={one.away}
    class:cut={cut < rowHeight}
    style:top={one.away ? `${offsetOf(one.index, rows)}px` : undefined}
    style:height={cut < rowHeight ? `${cut}px` : undefined}
    role="none"
  >
    {@render inner(one.row)}
  </li>
{/snippet}

{#snippet inner(one: FlatRow)}
  {@const { entry, depth } = one}
  {@const own = folderNote(entry)}
  {@const nested = own ? nestedIn(entry) : entry.children}
  {@const unwritten = entry.is_dir && !own}
  {@const opens = own?.path ?? (entry.is_dir ? folderNotePath(entry.path) : entry.path)}
  {@const name = labelOf(entry)}
  {@const named = workspace.naming}
  {#if named?.path === entry.path}
    <div
      class="orden-row row"
      class:is-quiet={unwritten}
      class:is-on={host.active === opens}
      class:is-picked={host.isSelected(entry.path)}
      class:is-wrong={wrong}
      style:--level={depth}
    >
      <FileMark mark={markOf(entry, own)} path={markPath(entry, own)} />
      {#key named}
        <NameField
          naming={named}
          value={nameToEdit(entry)}
          extension={named.making === 'database' ? '' : extensionOf(entry.name, entry.is_dir)}
          current={named.making ? undefined : entry.name}
          taken={workspace.namesBeside(entry.path)}
          bind:wrong
        />
      {/key}
      {#if nested.length}{@render twist(entry)}{/if}
    </div>
  {:else}
    <button
      class="orden-row row"
      data-path={entry.path}
      class:is-left-out={workspace.excluded.has(entry.path)}
      class:is-cut={fileClipboard.isCut(entry.path)}
      class:is-quiet={unwritten}
      class:is-taking={nesting(entry)}
      class:is-lifted={carrying.includes(entry.path)}
      class:is-on={host.active === opens}
      class:is-picked={host.isSelected(entry.path)}
      style:--level={depth}
      role="treeitem"
      aria-level={depth + 1}
      aria-setsize={one.size}
      aria-posinset={one.position}
      aria-selected={host.isSelected(entry.path)}
      aria-expanded={entry.is_dir ? standsOpen(entry, isOpen) : undefined}
      draggable={host.own}
      onclick={(event) => (onTwist(event) ? host.toggleFolder(entry.path) : pick(event, entry))}
      ondblclick={(event) => !onTwist(event) && tabAsk(event) === 'plain' && host.openRow(entry.path)}
      use:middleOpens={(event) => onTwist(event) || void host.openRow(entry.path, howFor(tabAsk(event)))}
      oncontextmenu={(event) => showRowMenu(event, entry, name)}
      use:longPress={(event) => showRowMenu(event, entry, name)}
      use:touchLift={lifting(entry)}
      ondragstart={(event) => startDrag(event, entry.path)}
      ondragend={endDrag}
      use:dropOver={(event) => overRow(event, entry)}
      ondragleave={(event) => stillInside(event) || dropTarget.clear()}
      ondrop={(event) => drop(event, entry)}
      onpointerenter={() => entry.evicted && keptAway.ahead(entry.path)}
    >
      <FileMark
        mark={markOf(entry, own)}
        path={host.own ? markPath(entry, own) : undefined}
        worn={host.own ? undefined : host.look?.(markPath(entry, own))}
      />
      {@render label(name)}
      {#if entry.evicted}
        {#await quietly(cloudMark()) then mark}<mark.default path={entry.path} />{/await}
      {/if}
      {#if hasOwnLink(opens)}<SharedMark label="Anyone with the link" />{/if}
      {#if protection.any && workspace.activeSpace && protection.marked(workspace.activeSpace.root, entry.path)}<SharedMark
          label="Protected"
          icon={LOCK_MARK}
        />{/if}
      {#if host.own && syncMark.asked}{#await syncMark.asked then Held}<Held path={opens} />{/await}{/if}
      {#if nested.length}{@render twist(entry)}{/if}
    </button>
  {/if}
{/snippet}

{#snippet twist(entry: Entry)}
  <span class="orden-row-meta twist">
    <Twist open={standsOpen(entry, isOpen)} />
  </span>
{/snippet}

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    position: relative;
    overflow-anchor: none;
  }
  .gap {
    pointer-events: none;
  }
  .cut {
    overflow: hidden;
  }
  .away {
    position: absolute;
    left: 0;
    right: 0;
  }
  .row.is-lifted {
    opacity: 0.35;
  }
  :global(.row.carried) {
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-shadow: var(--shadow-md, 0 6px 16px rgb(0 0 0 / 0.22));
    opacity: 0.95;
  }
  .row.is-left-out,
  .row.is-cut {
    opacity: 0.5;
  }
  .row {
    padding-inline-start: calc(var(--row-pad) + var(--level, 0) * var(--row-indent));
  }
  .twist {
    position: relative;
    align-self: stretch;
    display: grid;
    place-items: center;
    padding: 0 var(--space-1);
  }
  .row > .twist {
    max-width: none;
    overflow: visible;
  }
  .twist::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline: calc(-1 * var(--space-1)) calc(-1 * var(--row-pad));
  }
  :global([data-touch]) .twist::before {
    inset-inline-start: min(
      calc(-1 * var(--space-1)),
      calc(var(--icon-sm) + 2 * var(--space-1) + var(--row-pad) - var(--touch-target))
    );
  }
  .twist :global(svg) {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
  .row.is-quiet :global(.mark) {
    color: var(--muted-strong);
  }
  .row.is-on :global(.mark) {
    stroke: var(--accent);
    opacity: 1;
  }
</style>
