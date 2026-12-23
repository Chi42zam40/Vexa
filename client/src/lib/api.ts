/** Static application-owned connection errors; never wrap a raw provider response. */
export class ApiError extends Error {
  constructor(message: string, public readonly code: string) { super(message); this.name = 'ApiError'; }
}
