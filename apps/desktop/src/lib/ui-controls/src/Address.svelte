<script lang="ts">
  const { email }: { email: string } = $props()
</script>

<small
  >{#each email.split(/(?=[@.])/) as part, at (at)}<wbr />{part}{/each}</small
>
