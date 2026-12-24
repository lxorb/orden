<script lang="ts">
  import { account } from '../../accounts/src/api'
  import { changeProfile } from '../../profiles/src/api'
  import { EditRow, EditSheet } from '../../ui-controls/src/api'

  const bio = $derived(account.user?.bio ?? '')
  let editing = $state(false)
  let typed = $state('')
  function edit() {
    typed = bio
    editing = true
  }
</script>

<EditRow
  label="Bio"
  value={bio.trim() ? bio : null}
  empty="None"
  hint="A few words about you that the others see on your profile."
  onedit={edit}
/>
<EditSheet
  open={editing}
  title="Bio"
  ready={typed !== bio}
  onsave={() => changeProfile({ bio: typed.trim() })}
  onclose={() => (editing = false)}
>
  <label
    >Bio<textarea
      class="orden-field"
      rows="4"
      maxlength="190"
      placeholder="A few words about you"
      bind:value={typed}
      data-lands></textarea></label
  >
</EditSheet>
