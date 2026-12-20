const PHONES = ['android', 'ios']
export function carriesAi(mode: string, platform = process.env.TAURI_ENV_PLATFORM ?? ''): boolean {
  return mode !== 'web' && !PHONES.includes(platform)
}
export function carriesWebBackend(
  platform = process.env.TAURI_ENV_PLATFORM ?? '',
  triple = process.env.TAURI_ENV_TARGET_TRIPLE ?? '',
): boolean {
  return !(PHONES.includes(platform) && triple)
}
