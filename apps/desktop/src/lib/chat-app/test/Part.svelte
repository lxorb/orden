<script lang="ts">
  const { chat = null }: { chat?: string | null } = $props()
</script>

<p data-part={chat ?? ''}>{chat ?? 'part'}</p>
