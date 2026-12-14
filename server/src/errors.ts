export class Forbidden extends Error {
  constructor(message = "forbidden") {
    super(message);
  }
}

export class NotFound extends Error {
  constructor(message = "not found") {
    super(message);
  }
}

export class Conflict extends Error {
  constructor(message = "conflict") {
    super(message);
  }
}

export class RateLimited extends Error {}

// Invalid is a problem with the caller's input; its message is safe to show them.
export class Invalid extends Error {}

// KeyMissing means the values are there but this caller holds no key that opens them: a session from an
// email-code sign-in, or a teammate who hasn't been given the key yet. Its message is safe to show.
export class KeyMissing extends Error {}

// DekRequired means the scope still uses the server key, so there is no envelope for a local client.
export class DekRequired extends Error {}
