<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import { account } from '../../accounts/src/api'
  import { PhoneFrame } from '../../phone-kit/src/api'
  import { loadSignIn } from '../../sign-in/src/api'
  import { SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { Unloaded } from '../../ui-kit/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { signedIn } from './signed-in'

  const {
    name,
    children,
    sheets,
    ...rest
  }: { name: string; children: Snippet; sheets?: Snippet } & HTMLAttributes<HTMLDivElement> = $props()
  const GREETED = 2500
  const signed = $derived(signedIn())
  let asking = $state(!signedIn())
  $effect(() => {
    if (!signed) asking = true
  })
  $effect(() => {
    if (!signed || !asking) return
    const timer = setTimeout(() => (asking = false), GREETED)
    return () => clearTimeout(timer)
  })
  $effect(() => {
    if (signed && account.settling) account.settled()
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
  <SheetMenu />
  <SheetPrompt />
{/if}
