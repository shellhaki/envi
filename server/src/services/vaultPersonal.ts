// Store each owner's private selection of fictional login and note examples.
import type { Queryable } from "../db";

const examples = {
  library: {
    kind: "login", title: "Maple Library", website: "https://library.example",
    username: "reader@library.example", password: "Maple-Sample-Only!",
    note: "Fictional library account for this preview.",
  },
  journal: {
    kind: "login", title: "Daybook", website: "https://daybook.example",
    username: "writer@daybook.example", password: "Daybook-Sample-Only!",
    note: "Fictional journal account for this preview.",
  },
  house: {
    kind: "note", title: "House checklist",
    note: "Put the spare umbrella by the door. Water the basil on Thursday.\n\nThis note is fictional sample data.",
  },
  trip: {
    kind: "note", title: "Weekend packing list",
    note: "Pack a notebook, walking shoes and a light jacket.\n\nThis note is fictional sample data.",
  },
} as const;

type ExampleKey = keyof typeof examples;
type Example = (typeof examples)[ExampleKey];
export type Stored = { id: string; sample_key: ExampleKey };

export function isExample(key: string): key is ExampleKey {
  return Object.hasOwn(examples, key);
}

export function catalog() {
  return Object.entries(examples).map(([key, example]) => ({ key, kind: example.kind, title: example.title }));
}

export function sampleSummary(row: Stored) {
  const example: Example = examples[row.sample_key];
  return {
    id: row.id, sample_key: row.sample_key, kind: example.kind, title: example.title,
    subtitle: example.kind === "login" ? new URL(example.website).hostname : "Private note",
  };
}

export async function list(db: Queryable, owner: string) {
  const rows = await db.query<Stored>(
    "SELECT id, sample_key FROM vault_personal_samples WHERE owner_id = $1 ORDER BY added_at DESC, id",
    [owner],
  );
  return rows.filter(row => isExample(row.sample_key)).map(sampleSummary);
}

export async function add(db: Queryable, owner: string, key: ExampleKey) {
  const row = await db.one<Stored>(
    `INSERT INTO vault_personal_samples (owner_id, sample_key) VALUES ($1, $2)
     ON CONFLICT (owner_id, sample_key) DO UPDATE SET sample_key = EXCLUDED.sample_key
     RETURNING id, sample_key`,
    [owner, key],
  );
  return row ? sampleSummary(row) : undefined;
}

function owned(db: Queryable, owner: string, id: string) {
  return db.one<Stored>("SELECT id, sample_key FROM vault_personal_samples WHERE owner_id = $1 AND id = $2", [owner, id]);
}

export async function detail(db: Queryable, owner: string, id: string) {
  const row = await owned(db, owner, id);
  if (!row || !isExample(row.sample_key)) return undefined;
  return sampleDetail(row);
}

export function sampleDetail(row: Stored) {
  const example: Example = examples[row.sample_key];
  return example.kind === "login"
    ? { ...sampleSummary(row), kind: "login" as const, website: example.website, username: example.username, note: example.note }
    : { ...sampleSummary(row), kind: "note" as const, note: example.note };
}

export async function reveal(db: Queryable, owner: string, id: string) {
  const row = await owned(db, owner, id);
  return row && isExample(row.sample_key) ? samplePassword(row) : undefined;
}

export function samplePassword(row: Stored) {
  const example: Example = examples[row.sample_key];
  return example.kind === "login" ? { password: example.password } : undefined;
}

export function remove(db: Queryable, owner: string, id: string) {
  return db.exec("DELETE FROM vault_personal_samples WHERE owner_id = $1 AND id = $2", [owner, id]);
}
