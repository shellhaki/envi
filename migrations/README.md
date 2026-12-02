# Migrations

`schema.sql` is the whole schema as it stands. A new database (a self-hosted instance, the tests) is
created from it directly, never by replaying the numbered files.

The numbered files are the changes applied, in order, to databases that already existed when each
change was made. They start at `002`: the original schema was the baseline, and it is part of
`schema.sql` rather than a file of its own.

When the schema changes, add the next numbered file and make the same change in `schema.sql`.
