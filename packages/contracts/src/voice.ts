export interface VoiceRecording {
  stop(): Promise<void>
}
export interface VoicePort {
  record(piece: (bytes: ArrayBuffer, extension: string) => void): Promise<VoiceRecording>
  wordsIn(bytes: ArrayBuffer): Promise<string>
}
export interface VoicePorts {
  readonly voice: VoicePort
}
