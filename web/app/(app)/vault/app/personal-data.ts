export const personalItemsUrl = "/vault/personal/items";
export type Kind = "login" | "note";

export type PersonalSummary = {
  id: string;
  sample_key: string;
  kind: Kind;
  title: string;
  subtitle: string;
};

export type PersonalDetail = PersonalSummary & (
  { kind: "login"; website: string; username: string; note: string } |
  { kind: "note"; note: string }
);

export type PersonalItems = {
  items: PersonalSummary[];
  catalog: { key: string; kind: Kind; title: string }[];
};
