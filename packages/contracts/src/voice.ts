export interface VoiceRecording {
  stop(): Promise<void>
}
interface VoicePort {
  record(piece: (bytes: ArrayBuffer, extension: string) => void, over: () => void): Promise<VoiceRecording>
  wordsIn(bytes: ArrayBuffer): Promise<string>
}
export interface VoicePorts {
  readonly voice: VoicePort
}
