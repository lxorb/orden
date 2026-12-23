<script lang="ts">
  import type { Field } from '@orden/pass/types'
  import { fieldKindIcon, fieldShape, totpWrong } from '../../pass-sync/src/api'
  import EditField from './EditField.svelte'

  /* eslint-disable prefer-const, @typescript-eslint/no-useless-default-assignment -- the content is bindable, and a $props() pattern cannot be split */
  let { fields = $bindable(), oninput }: { fields: Field[]; oninput: () => void } = $props()
  /* eslint-enable prefer-const, @typescript-eslint/no-useless-default-assignment */
  function remove(id: string) {
    fields = fields.filter((one) => one.id !== id)
    oninput()
  }
</script>

{#each fields as field (field.id)}
  <EditField
    named
    icon={fieldKindIcon(field.kind)}
    bind:label={field.name}
    bind:value={field.value}
    kind={fieldShape(field.kind)}
    mono={field.kind === 'totp'}
    invalid={field.kind === 'totp' ? totpWrong(field.value) : null}
    {oninput}
    onremove={() => remove(field.id)}
  />
{/each}
