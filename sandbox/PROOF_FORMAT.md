# Proof format

A proof is a JSON file that reproduces one finding against a booted stack. No
agent is involved: `envi sandbox replay` boots the stack clean, runs every
proof, resets, and runs them all again. A finding is kept only when its proof
passes on both clean boots.

```json
{
  "id": "F-001",
  "title": "Any signed-in user can read anyone's note",
  "target": "http://127.0.0.1:8077",
  "steps": [
    {
      "name": "own note loads",
      "method": "GET",
      "path": "/notes/1",
      "headers": {"Authorization": "Bearer token-alice"},
      "expect": {"status": 200, "contains": "Alice's deploy checklist"}
    },
    {
      "name": "ten transfers at once",
      "method": "POST",
      "path": "/transfer",
      "headers": {"Authorization": "Bearer token-alice"},
      "body": {"to": "bob", "amount_cents": 1000},
      "repeat": {"count": 10},
      "expect": {"status": 200}
    }
  ]
}
```

Fields: `id` (F-NNN, matches the filename), `title`, `target` (the booted
stack; `--target` overrides it). Each step sends one request: `method`
(default GET), `path` (already URL-encoded), `headers`, `body` (an object,
sent as JSON). `expect` says what the bug looks like: `status` (exact),
`contains` (a substring of the response body), `not_contains` (must be
absent). Every key in `expect` must hold. `repeat.count` fires that many
requests at once; each one must meet `expect`.

Write one control step before the exploit when the route has correct
behaviour to contrast with: it passes when the app behaves, the exploit
passes only because of the bug. Replay output never prints response bodies,
so a secret a proof looks for is never shown in the terminal.
