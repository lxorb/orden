<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import { account } from '../../accounts/src/api'
  import { whenQuiet } from '../../platform/src/api'
  import { PhoneFrame } from '../../phone-kit/src/api'
  import { loadSignIn } from '../../sign-in/src/api'
  import { SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { Progress, Unloaded } from '../../ui-kit/src/api'
  import OwnUndo from './OwnUndo.svelte'
  import { signedIn } from './signed-in'

  const {
    name,
    children,
    sheets,
    ...rest
  }: { name: string; children: Snippet; sheets?: Snippet } & HTMLAttributes<HTMLDivElement> = $props()
  const signed = $derived(signedIn())
  let asking = $state(!signedIn())
  const greeted = whenQuiet(() => (asking = false), 2500)
  $effect(() => {
    if (!signed) asking = true
  })
  $effect(() => {
    if (!signed || !asking) return
    greeted()
    return () => greeted.cancel()
  })
  $effect(() => {
    if (signed) account.settling.done()
  })
</script>

{#if asking}
  {#await loadSignIn() then { default: SignIn }}
    <SignIn {name} alone={false} onsignedin={() => (asking = false)} />
  {:catch}
    <Unloaded />
  {/await}
{:else}
  <PhoneFrame {...rest}>
    {@render children()}
    <OwnUndo />
  </PhoneFrame>
  {@render sheets?.()}
  <Progress over />
  <SheetMenu />
  <SheetPrompt />
{/if}
