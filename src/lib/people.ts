// Money sent to and received from each person. Banks cut names short, add
// titles and mix Thai with English, so one person can appear several ways.

export type PersonTx = {
  id: string;
  occurred_at: string;
  description: string | null;
  amount: number;
  direction: string;
};

export type Person = {
  key: string;
  name: string;
  paid: number;
  received: number;
  times: number;
  last: string;
};

const BANKS = /^(?:scb|ktb|ttb|bbl|bay|gsb|kbank|uobt?|promptpay|ref)\s+/i;
const TITLES = /^(?:mrs|mr|ms|miss|master|นางสาว|นาย|นาง|น\.\s*ส\.)(?:\.\s*|\s+)/i;
const THAI_TITLES = /^(?:นางสาว|น\.\s*ส\.|นาย(?=\s)|นาง(?=\s))\s*/;
const BUSINESS =
  /\b(?:co|ltd|company|insurance|clinic|shop|money|pay|resort|hotel|restaurant|dining)\b/i;

/** Null when the row isn't a payment to or from a named person. */
export function parsePerson(description: string | null): { words: string[]; account: string | null } | null {
  const m = /^(?:transfer\s+)?(?:to|from)\s+(.*)$/i.exec((description ?? "").trim());
  if (!m) return null;
  let text = m[1].split(/\+\s*\+|\(/)[0].trim() + " ";
  text = text.replace(BANKS, "");
  const account = /^x(\d{4})\s+/i.exec(text)?.[1] ?? null;
  text = text.replace(/^x\d{4}\s+/i, "");
  text = text.replace(THAI_TITLES, "").replace(TITLES, "").replace(/^miss(?=[a-z]{4})/i, "").trim();
  if (!text || BUSINESS.test(text)) return null;
  const words = (text.toLowerCase().match(/[\p{L}\p{M}][\p{L}\p{M}-]*/gu) ?? []).slice(0, 2);
  // A bank name alone ("From TTB") says nothing about who it was.
  if (words.length === 0 || BANKS.test(`${words.join(" ")} `)) return null;
  return { words, account };
}

const isThai = (s: string) => /[\u0E00-\u0E7F]/.test(s);
// Surnames match when one is the other cut short, or the first four letters agree
// (one name can be spelled two ways in English).
const fits = (a: string, b: string) =>
  a.startsWith(b) || b.startsWith(a) || (a.length >= 4 && a.slice(0, 4) === b.slice(0, 4));
const title = (words: string[]) => words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

export function summarizePeople(transactions: PersonTx[], ownName: string | null = null) {
  type Group = { first: string; surname: string; accounts: Set<string>; rows: PersonTx[] };
  const groups: Group[] = [];
  const parsed = transactions
    .map((t) => ({ t, p: parsePerson(t.description) }))
    .filter((x): x is { t: PersonTx; p: NonNullable<typeof x.p> } => x.p != null)
    .filter((x) => !ownName || x.p.words[0] !== ownName.toLowerCase());

  // Longest surnames first, so a cut-short one joins the fuller name.
  const order = [...parsed].sort(
    (a, b) => (b.p.words[1] ?? "").length - (a.p.words[1] ?? "").length || a.t.id.localeCompare(b.t.id)
  );
  for (const { t, p } of order) {
    const [first, surname = ""] = p.words;
    // Join only when exactly one person fits; otherwise two people could be mixed.
    const found = groups.filter((g) => g.first === first && fits(g.surname, surname));
    let group = found.length === 1 ? found[0] : undefined;
    if (!group && found.length > 1) group = found.find((g) => g.surname === surname);
    if (!group) {
      group = { first, surname, accounts: new Set(), rows: [] };
      groups.push(group);
    }
    if (p.account) group.accounts.add(p.account);
    group.rows.push(t);
  }

  // The same account under a Thai and an English name is one person.
  for (const thai of groups.filter((g) => isThai(g.first))) {
    const english = groups.filter(
      (g) => !isThai(g.first) && g.rows.length > 0 && [...thai.accounts].some((a) => g.accounts.has(a))
    );
    if (english.length !== 1) continue;
    english[0].rows.push(...thai.rows);
    thai.rows = [];
  }

  const people = groups
    .filter((g) => g.rows.length > 0)
    .map((g): Person => {
      const sum = (direction: string) =>
        g.rows.filter((r) => r.direction === direction).reduce((s, r) => s + Number(r.amount), 0);
      return {
        key: `${g.first} ${g.surname}`.trim(),
        name: title([g.first, g.surname].filter(Boolean)),
        paid: sum("debit"),
        received: sum("credit"),
        times: g.rows.length,
        last: g.rows.reduce((max, r) => (r.occurred_at > max ? r.occurred_at : max), ""),
      };
    })
    .sort((a, b) => b.paid + b.received - (a.paid + a.received) || a.key.localeCompare(b.key));

  return {
    people,
    paid: people.reduce((s, p) => s + p.paid, 0),
    received: people.reduce((s, p) => s + p.received, 0),
  };
}
