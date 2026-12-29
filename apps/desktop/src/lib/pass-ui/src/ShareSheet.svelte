<script lang="ts">
  import type { Member } from '@orden/pass/wire'
  import UserMinus from 'lucide/dist/esm/icons/user-minus.mjs'
  import { account } from '../../accounts/src/api'
  import { message, prompt, said } from '../../ui-kit/src/api'
  import { Select, Sheet, SwitchSetting } from '../../ui-controls/src/api'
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
    sure as asks,
  } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import Act from './Act.svelte'
  import SafetyCode from './SafetyCode.svelte'
  import VaultMark from './VaultMark.svelte'

  const { ui }: { ui: PassUi } = $props()
  const SETTLE = 500
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const asked = $derived(ui.asked('share'))
  class Opening {
    readonly vault: string | null
    members = $state.raw<Member[]>([])
    reading = $state(false)
    email = $state('')
    role = $state<InvitedRole>('viewer')
    codes = $state.raw<readonly string[]>([])
    readonly doing = new Doing()
    constructor(sheet: typeof asked) {
      this.vault = sheet?.vault ?? null
    }
  }
  const now = $derived(new Opening(asked))
  const doing = $derived(now.doing)
  const email = $derived(now.email.trim())
  const vault = $derived(pass.vaults.find((one) => one.id === now.vault) ?? null)
  const signedIn = $derived(account.user !== null)
  const me = $derived(emailOf(account.user?.email ?? ''))
  const managing = $derived(vault !== null && mayManage(vault))
  const owning = $derived(vault !== null && mayHandOn(vault))
  const roles = $derived(INVITED_ROLES.map((one) => ({ value: one, label: roleName(one) })))
  const heirs = $derived(
    now.members.filter((one) => one.state === 'active' && one.role !== 'owner' && one.email !== me),
  )
  const nameOf = (member: Member) => member.name || member.email
  const changeable = (member: Member) => managing && member.role !== 'owner' && member.email !== me
  const waiting = (member: Member) => managing && member.state === 'confirm'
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
  let settled = $state('')
  $effect(() => {
    const typed = email
    const timer = setTimeout(() => (settled = typed), SETTLE)
    return () => clearTimeout(timer)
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
    const [to, { role }] = [email, here]
    if (!EMAIL.test(to)) return
    const invite = async (id: string) => {
      await pass.invite(id, await pass.person(to), role)
      here.email = ''
      said.say(`Invitation sent to ${to}`)
    }
    void acted(here, invite, 'The invitation could not be sent.')
  }
  function confirmed(here: Opening, member: Member, sure: Person) {
    void acted(here, (id) => pass.confirmMember(id, sure, member.role), 'They could not be confirmed.')
  }
  async function confirm(member: Member) {
    const here = now
    const found = await pass.memberPerson(member).catch(() => null)
    if (found?.known === 'confirmed') confirmed(here, member, found)
    else if (!here.codes.includes(member.email)) here.codes = [...here.codes, member.email]
  }
  function shownCode({ email }: Member) {
    now.codes = now.codes.includes(email) ? now.codes.filter((one) => one !== email) : [...now.codes, email]
  }
  function roleChanged(member: Member, next: InvitedRole) {
    void acted(now, (id) => pass.setRole(id, member.email, next), 'The role could not be changed.')
  }
  async function removed(member: Member) {
    const here = now
    const agreed = await asks({
      title: `Remove ${nameOf(member)}?`,
      detail: 'The vault gets a new key. What they kept from before stays readable to them.',
      confirmLabel: 'Remove',
    })
    if (agreed) await acted(here, (id) => pass.removeMember(id, member.email), 'They could not be removed.')
  }
  async function handedOn() {
    const [here, able] = [now, heirs]
    const to = await prompt.choose('pass', {
      title: 'Transfer ownership to',
      options: able.map((one) => ({ id: one.email, label: nameOf(one) })),
    })
    if (!to) return
    const heir = able.find((one) => one.email === to)
    const agreed = await asks({
      title: `Make ${heir ? nameOf(heir) : to} the owner?`,
      detail: 'You stay a manager of the vault.',
      confirmLabel: 'Transfer',
      danger: false,
    })
    if (agreed) await acted(here, (id) => pass.transfer(id, to), 'The vault could not be handed on.')
  }
  async function left() {
    if (!vault) return
    const { id } = vault
    const [here, on, sheet] = [now, ui, asked]
    const agreed = await asks({
      title: `Leave ${vault.name}?`,
      detail: 'Its items leave this device. Somebody who manages it can invite you again.',
      confirmLabel: 'Leave',
    })
    if (!agreed) return
    await here.doing.run(async () => {
      await pass.leave(id)
      on.shut(sheet)
      await on.choose({ kind: 'all' })
    }, 'You could not leave the vault.')
  }
  function hidden(on: boolean) {
    void acted(now, (id) => pass.updateVault(id, { hidePasswordsFromViewers: on }), 'The vault could not be kept.')
  }
</script>

<Sheet source="pass" open={asked !== null} title={vault ? `Share ${vault.name}` : 'Share'} onclose={ui.close}>
  {#snippet mark()}
    {#if vault}<VaultMark color={vault.color} icon={vault.icon} mark={vault.mark} />{/if}
  {/snippet}
  <div class="share">
    {#if !signedIn}
      <p class="orden-quiet" data-signed-out>{account.unreached ? 'Offline' : 'Sign in to share'}</p>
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
          <button class="orden-button" type="submit" disabled={doing.busy || !EMAIL.test(email)}>Invite</button>
        </form>
        {#if email === settled && EMAIL.test(email)}
          <SafetyCode
            read={() => pass.person(email).catch(() => undefined)}
            disabled={doing.busy}
            onwrong={(words: string) => (doing.wrong = words)}
          >
            {#snippet children(person: Person)}
              <p class="orden-quiet">
                {person.known === 'confirmed'
                  ? 'Pass gives them the vault’s key when you invite them.'
                  : 'Read it to them. Only once you press Codes match does Pass give them the vault’s key.'}
              </p>
            {/snippet}
          </SafetyCode>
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
              {#if waiting(member)}
                <button class="orden-chip" type="button" disabled={doing.busy} onclick={() => void confirm(member)}
                  >Confirm</button
                >
              {/if}
              {#if member.pub !== null && member.email !== me}
                <button
                  class="orden-chip"
                  type="button"
                  aria-pressed={now.codes.includes(member.email)}
                  onclick={() => shownCode(member)}>Safety code</button
                >
              {/if}
              {#if changeable(member)}
                <Act
                  icon={UserMinus}
                  label="Remove {nameOf(member)}"
                  disabled={doing.busy}
                  onclick={() => void removed(member)}
                />
              {/if}
            </div>
            {#if now.codes.includes(member.email)}
              <div class="code">
                <SafetyCode
                  read={() => pass.memberPerson(member)}
                  disabled={doing.busy}
                  onmatch={(sure: Person) => {
                    if (waiting(member)) confirmed(now, member, sure)
                  }}
                  onwrong={(words: string) => (doing.wrong = words)}
                />
              </div>
            {/if}
          </div>
        {:else}
          <p class="orden-quiet empty">{now.reading ? 'Reading…' : 'Only you'}</p>
        {/each}
      </div>

      {#if managing}
        <div class="card">
          <SwitchSetting
            class="pass-row"
            label="Hide passwords from viewers"
            on={vault.hidePasswordsFromViewers}
            disabled={doing.busy}
            onchange={hidden}
          />
        </div>
      {:else if hidesPasswords(vault)}
        <p class="orden-quiet">Passwords in this vault are hidden from you.</p>
      {/if}

      {#if doing.wrong}<p class="orden-wrong" role="alert">{doing.wrong}</p>{/if}

      <div class="orden-acts">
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
  .share :global(.safety) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
    margin: 0;
  }
  .share :global(.safety code) {
    font-family: var(--font-mono);
    letter-spacing: 0.04em;
    -webkit-user-select: all;
    user-select: all;
  }
  .empty {
    padding: var(--space-2) var(--space-3);
  }
  .danger {
    color: var(--danger-word);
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
