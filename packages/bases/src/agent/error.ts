export class AgentError extends Error {
  constructor(
    readonly code: 'bad_arguments' | 'not_found',
    message: string,
  ) {
    super(message)
    this.name = 'AgentError'
  }
}
