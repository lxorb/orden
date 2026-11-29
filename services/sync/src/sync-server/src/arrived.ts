export function arrived(at: string): string {
  return `joined_at = coalesce(space_members.joined_at, ${at})`
}
