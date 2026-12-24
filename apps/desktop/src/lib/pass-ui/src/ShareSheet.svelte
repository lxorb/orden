<script lang="ts">
  import type { Member } from '@orden/pass/wire'
  import UserMinus from 'lucide/dist/esm/icons/user-minus.mjs'
  import { account } from '../../accounts/src/api'
  import { unawaited } from '@orden/contracts'
  import { message, prompt, said } from '../../ui-kit/src/api'
  import { Select, Sheet } from '../../ui-controls/src/api'
  import {
    emailOf,
    hidesPasswords,
    INVITED_ROLES,
    type InvitedRole,
    mayHandOn,
    mayManage,
    pass,
    type PassUi,
    type Person,
    roleName,
    stateName,
  } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import Glyph from './Glyph.svelte'
  import SwitchRow from './SwitchRow.svelte'
  import VaultMark from './VaultMark.svelte'

  const { ui }: { ui: PassUi } = $props()
  const SETTLE = 500
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const asked = $derived(ui.sheet?.kind === 'share' ? ui.sheet : null)
  class Opening {
    readonly vault: string | null
    members = $state.raw<Member[]>([])
    reading = $state(false)
    email = $state('')
    role = $state<InvitedRole>('viewer')
    person = $state.raw<Person | undefined>(undefined)
    codes = $state.raw<Record<string, Person>>({})
    readonly doing = new Doing()
    constructor(sheet: typeof asked) {
      this.vault = sheet?.vault ?? null
    }
  }
  const now = $derived(new Opening(asked))
  const doing = $derived(now.doing)
  const vault = $derived(pass.vaults.find((one) => one.id === now.vault) ?? null)
  const signedIn = $derived(account.user !== null)
  const me = $derived(emailOf(account.user?.email ?? ''))
  const managing = $derived(vault !== null && mayManage(vault))
  const owning = $derived(vault !== null && mayHandOn(vault))
  const roles = $derived(INVITED_ROLES.map((one) => ({ value: one, label: roleName(one) })))
  const heirs = $derived(
    now.members.filter((one) => one.state === 'active' && one.role !== 'owner' && one.email !== me),
  )
  const close = () => (ui.sheet = null)
  const nameOf = (member: Member) => member.name || member.email
  const changeable = (member: Member) => managing && member.role !== 'owner' && member.email !== me
  async function reread(here: Opening, id: string) {
    here.reading = true
    try {
      here.members = await pass.members(id)
    } catch (error) {
      here.doing.wrong = message(error, 'The members could not be read.')
    } finally {
      here.reading = false
    }
  }
  $effect(() => {
    if (now.vault !== null && signedIn) void reread(now, now.vault)
  })
  $effect(() => {
    const here = now
    const typed = here.email.trim()
    here.person = undefined
    if (!signedIn || !EMAIL.test(typed)) return
    let current = true
    const timer = setTimeout(() => {
      pass
        .person(typed)
        .then((found) => {
          if (current) here.person = found
        })
        .catch(() => undefined)
    }, SETTLE)
    return () => {
      current = false
      clearTimeout(timer)
    }
  })
  async function acted(here: Opening, run: (id: string) => Promise<void>, fallback: string) {
    const id = here.vault
    if (id === null) return
    await here.doing.run(async () => {
      await run(id)
      await reread(here, id)
    }, fallback)
  }
  function invited(event: SubmitEvent) {
    event.preventDefault()
    const here = now
    const { role } = here
    const to = here.email.trim()
    if (!EMAIL.test(to)) return
    const invite = async (id: string) => {
      const person = here.person?.email === emailOf(to) ? here.person : await pass.person(to)
      here.person = person
      await pass.invite(id, person, role)
      here.email = ''
      said.say(`Invitation sent to ${to}`)
    }
    void acted(here, invite, 'The invitation could not be sent.')
  }
  async function matched(here: Opening, found: Person) {
    try {
      const sure = await pass.codesMatch(found)
      if (here.person?.email === sure.email) here.person = sure
      if (sure.email in here.codes) here.codes = { ...here.codes, [sure.email]: sure }
      return sure
    } catch (error) {
      here.doing.wrong = message(error, 'The safety code could not be kept.')
      return null
    }
  }
  async function confirmed(here: Opening, member: Member) {
    const found = here.codes[member.email] ?? (await pass.memberPerson(member).catch(() => null))
    if (!found) return
    if (found.known !== 'confirmed') {
      here.codes = { ...here.codes, [member.email]: found }
      return
    }
    unawaited(acted(here, (id) => pass.confirmMember(id, found), 'They could not be confirmed.'))
  }
  async function matchedMember(here: Opening, member: Member, found: Person) {
    const sure = await matched(here, found)
    if (sure && member.state === 'confirm') await confirmed(here, member)
  }
  function roleChanged(member: Member, next: InvitedRole) {
    void acted(now, (id) => pass.setRole(id, member.email, next), 'The role could not be changed.')
  }
  async function removed(member: Member) {
    const here = now
    const sure = await prompt.confirm({
      until: pass.opened,
      title: `Remove ${nameOf(member)}?`,
      detail: 'The vault gets a new key. What they kept from before stays readable to them.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (sure) await acted(here, (id) => pass.removeMember(id, member.email), 'They could not be removed.')
  }
  async function shownCode(member: Member) {
    const here = now
    if (member.email in here.codes) {
      here.codes = Object.fromEntries(Object.entries(here.codes).filter(([one]) => one !== member.email))
      return
    }
    try {
      const found = await pass.memberPerson(member)
      here.codes = { ...here.codes, [member.email]: found }
    } catch (error) {
      here.doing.wrong = message(error, 'The safety code could not be read.')
    }
  }
  async function handedOn() {
    const here = now
    const to = await prompt.choose({
      until: pass.opened,
      title: 'Transfer ownership to',
      options: heirs.map((one) => ({ id: one.email, label: nameOf(one) })),
    })
    if (!to) return
    const heir = heirs.find((one) => one.email === to)
    const sure = await prompt.confirm({
      until: pass.opened,
      title: `Make ${heir ? nameOf(heir) : to} the owner?`,
      detail: 'You stay a manager of the vault.',
      confirmLabel: 'Transfer',
    })
    if (sure) await acted(here, (id) => pass.transfer(id, to), 'The vault could not be handed on.')
  }
  async function left() {
    if (!vault) return
    const { id } = vault
    const sheet = asked
    const sure = await prompt.confirm({
      until: pass.opened,
      title: `Leave ${vault.name}?`,
      detail: 'Its items leave this device. Somebody who manages it can invite you again.',
      confirmLabel: 'Leave',
      danger: true,
    })
    if (!sure) return
    await doing.run(async () => {
      await pass.leave(id)
      ui.shut(sheet)
      await ui.choose({ kind: 'all' })
    }, 'You could not leave the vault.')
  }
  function hidden(on: boolean) {
    void acted(now, (id) => pass.updateVault(id, { hidePasswordsFromViewers: on }), 'The vault could not be kept.')
  }
</script>

{#snippet safety(found: Person | undefined, match: (found: Person) => void)}
  {#if found?.code === null}
    <p class="pass-quiet" data-safety>They have not set up Pass yet. Confirm them here once they have.</p>
  {:else if found}
    {#if found.known === 'changed'}
      <p class="pass-wrong" role="alert" data-changed>
        Their key is not the one this device knew. Check their safety code with them again.
      </p>
    {/if}
    <p class="safety" data-safety>
      <span class="pass-quiet">Safety code</span>
      <code dir="ltr">{found.code}</code>
      {#if found.known === 'confirmed'}
        <span class="pass-quiet" data-matched>Checked</span>
      {:else}
        <button class="orden-button is-soft" type="button" disabled={doing.busy} onclick={() => match(found)}
          >Codes match</button
        >
      {/if}
    </p>
  {/if}
{/snippet}

<Sheet open={asked !== null} title={vault ? `Share ${vault.name}` : 'Share'} onclose={close}>
  {#snippet mark()}
    {#if vault}<VaultMark color={vault.color} icon={vault.icon} mark={vault.mark} />{/if}
  {/snippet}
  <div class="share">
    {#if !signedIn}
      <p class="pass-quiet" data-signed-out>{account.unreached ? 'Offline' : 'Sign in to share'}</p>
    {:else if vault}
      {#if managing}
        <form class="invite" onsubmit={invited}>
          <input
            class="orden-field is-value"
            type="email"
            autocomplete="off"
            placeholder="Email address"
            aria-label="Email address"
            bind:value={now.email}
            data-lands
          />
          <Select
            label="Role"
            value={now.role}
            options={roles}
            onchange={(next: string) => (now.role = next as InvitedRole)}
          />
          <button class="orden-button" type="submit" disabled={doing.busy || !EMAIL.test(now.email.trim())}
            >Invite</button
          >
        </form>
        {@render safety(now.person, (found) => void matched(now, found))}
        {#if now.person?.code}
          <p class="pass-quiet">
            {now.person.known === 'confirmed'
              ? 'Pass gives them the vault’s key when you invite them.'
              : 'Read it to them. Only once you press Codes match does Pass give them the vault’s key.'}
          </p>
        {/if}
      {/if}

      <h3 class="orden-section">Members</h3>
      <div class="card members" aria-busy={now.reading}>
        {#each now.members as member (member.email)}
          <div class="member" data-member={member.email}>
            <div class="orden-setting row">
              <span class="who">
                <span class="name">{nameOf(member)}{member.email === me ? ` (you)` : ''}</span>
                {#if member.name}<span class="email">{member.email}</span>{/if}
                <span class="state" data-state={member.state}>{stateName(member.state, managing)}</span>
              </span>
              {#if changeable(member)}
                <div class="pick">
                  <Select
                    label="Role of {nameOf(member)}"
                    value={member.role}
                    options={roles}
                    disabled={doing.busy}
                    onchange={(next: string) => roleChanged(member, next as InvitedRole)}
                  />
                </div>
              {:else}
                <span class="text role">{roleName(member.role)}</span>
              {/if}
              {#if member.state === 'confirm' && managing}
                <button
                  class="orden-chip"
                  type="button"
                  disabled={doing.busy}
                  onclick={() => void confirmed(now, member)}>Confirm</button
                >
              {/if}
              {#if member.pub !== null && member.email !== me}
                <button
                  class="orden-chip"
                  type="button"
                  aria-pressed={member.email in now.codes}
                  onclick={() => void shownCode(member)}>Safety code</button
                >
              {/if}
              {#if changeable(member)}
                <button
                  class="orden-glyph"
                  type="button"
                  disabled={doing.busy}
                  aria-label="Remove {nameOf(member)}"
                  title="Remove {nameOf(member)}"
                  onclick={() => void removed(member)}
                >
                  <Glyph icon={UserMinus} />
                </button>
              {/if}
            </div>
            {#if member.email in now.codes}
              <div class="code">
                {@render safety(now.codes[member.email], (found) => void matchedMember(now, member, found))}
              </div>
            {/if}
          </div>
        {:else}
          <p class="pass-quiet empty">{now.reading ? 'Reading…' : 'Only you'}</p>
        {/each}
      </div>

      {#if managing}
        <div class="card">
          <SwitchRow
            label="Hide passwords from viewers"
            on={vault.hidePasswordsFromViewers}
            disabled={doing.busy}
            onchange={hidden}
          />
        </div>
      {:else if hidesPasswords(vault)}
        <p class="pass-quiet">Passwords in this vault are hidden from you.</p>
      {/if}

      {#if doing.wrong}<p class="pass-wrong" role="alert">{doing.wrong}</p>{/if}

      <div class="pass-buttons">
        {#if owning}
          <button
            class="orden-button is-quiet"
            type="button"
            disabled={doing.busy || heirs.length === 0}
            onclick={() => void handedOn()}>Transfer ownership</button
          >
        {:else}
          <button class="orden-button is-quiet danger" type="button" disabled={doing.busy} onclick={() => void left()}
            >Leave vault</button
          >
        {/if}
      </div>
    {/if}
  </div>
</Sheet>

<style>
  .share {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: 0 var(--space-2) var(--space-2);
  }
  .invite {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: var(--space-2);
    align-items: center;
  }
  .card {
    overflow: hidden;
  }
  .member + .member {
    border-top: 1px solid var(--line);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }
  .pick {
    flex: none;
    width: 8.5rem;
  }
  .who {
    flex: 1;
    min-width: 10rem;
    display: flex;
    flex-direction: column;
  }
  .name {
    color: var(--text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .email,
  .state,
  .role {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .state[data-state='confirm'] {
    color: var(--text-strong);
  }
  .code {
    padding: 0 var(--space-3) var(--space-2);
  }
  .safety {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
    margin: 0;
  }
  .safety code {
    font-family: var(--font-mono);
    letter-spacing: 0.04em;
    -webkit-user-select: all;
    user-select: all;
  }
  .empty {
    padding: var(--space-2) var(--space-3);
  }
  .danger {
    color: var(--danger);
  }
  @media (max-width: 520px) {
    .invite {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .invite input {
      grid-column: 1 / -1;
    }
  }
</style>
