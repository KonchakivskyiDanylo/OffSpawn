/** Thrown anywhere under a route: the status and message the caller is sent. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
