<script lang="ts">
  import { brandOf, shortExpiry } from '@orden/pass/card'
  import { CARD_BRANDS, type Card } from '@orden/pass/types'
  import EditCard from './EditCard.svelte'
  import EditField from './EditField.svelte'
  import EditPick from './EditPick.svelte'
  import { FIELD_ICONS, brandLabel } from '../../pass-sync/src/api'

  /* eslint-disable prefer-const, @typescript-eslint/no-useless-default-assignment -- the content is bindable, and a $props() pattern cannot be split */
  let { content = $bindable(), oninput }: { content: Card; oninput: () => void } = $props()
  /* eslint-enable prefer-const, @typescript-eslint/no-useless-default-assignment */
  const brands = $derived(CARD_BRANDS.map((brand) => ({ value: brand, label: brandLabel(brand) })))
  function numberTyped() {
    if (/\d/.test(content.number)) content.brand = brandOf(content.number)
    oninput()
  }
  function expiryTyped() {
    const typed = content.expiry.replace(/\D/g, '')
    const digits = typed.slice(0, typed.startsWith('20', 2) ? 6 : 4)
    content.expiry = digits.length > 2 ? shortExpiry(`${digits.slice(0, 2)}/${digits.slice(2)}`) : digits
    oninput()
  }
</script>

<EditCard>
  <EditField label="Name on card" icon={FIELD_ICONS.holder} bind:value={content.holder} {oninput} />
  <EditField
    label="Card number"
    icon={FIELD_ICONS.number}
    bind:value={content.number}
    inputmode="numeric"
    mono
    oninput={numberTyped}
  />
  <EditPick
    label="Card type"
    value={content.brand}
    options={brands}
    width="min(12rem, 50%)"
    indented
    onchange={(value: string) => {
      content.brand = CARD_BRANDS.find((brand) => brand === value) ?? 'other'
      oninput()
    }}
  />
  <EditField
    label="Expiration date"
    icon={FIELD_ICONS.expiry}
    bind:value={() => shortExpiry(content.expiry), (next: string) => (content.expiry = next)}
    inputmode="numeric"
    placeholder="MM/YY"
    oninput={expiryTyped}
  />
  <EditField
    label="Security code"
    icon={FIELD_ICONS.code}
    bind:value={content.code}
    kind="hidden"
    inputmode="numeric"
    {oninput}
  />
  <EditField label="PIN" icon={FIELD_ICONS.pin} bind:value={content.pin} kind="hidden" inputmode="numeric" {oninput} />
</EditCard>
