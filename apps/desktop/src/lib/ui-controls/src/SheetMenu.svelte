<script lang="ts">
  import { menu, type MenuItem } from '../../ui-kit/src/api'
  import BottomSheet from './BottomSheet.svelte'
  import SheetRows from './SheetRows.svelte'

  function chosen(item: MenuItem) {
    if (item.more) {
      void item.more().then((rows) => menu.replace(rows))
      return
    }
    if (!item.keep) menu.hide()
    item.run()
  }
</script>

<BottomSheet source={menu.source} open={menu.open} label={menu.title ?? 'Menu'} onclose={() => menu.hide()}>
  {#if menu.title}<h2 class="title">{menu.title}</h2>{/if}
  <SheetRows items={menu.items} onpick={chosen} />
</BottomSheet>

<style>
  .title {
    margin: 0 0 var(--space-2);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
</style>
