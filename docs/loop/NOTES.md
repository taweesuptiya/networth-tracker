# Builder loop notes

This repo is public. Never write amounts, names or account details here, in commit messages or in tests.

## Rounds

| Round | Branch | Feature | Audit | Tries |
|---|---|---|---|---|
| 1 | loop/r1-data-health | Data health page | Live on main | – |
| 2 | loop/r2-spending | Spending: recent months against earlier ones, large payments | PASS | 2 |
| 3 | loop/r3-budget | Budget: year so far by category | PASS | 3 |
| 4 | loop/r4-investments | Investments: money added against price moves | PASS | 2 |
| 5 | loop/r5-subscriptions | Subscriptions: yearly cost per service, repeat charges | PASS | 3 |
| 6 | loop/r6-saved-twice | Saved twice: charges recorded in both workspaces | PASS | 2 |

Stopped after round 6: five passed features (r2 to r6) wait for the owner. A dry-run merge of all five onto main was clean.

## Audit log: what failed first

- r2: with 6 months chosen, the earlier period reached back before the first records. Now it says so.
- r3: a loan's budget is the whole payment, but only its interest was counted. Whole payments are now compared.
- r4: holdings first recorded this year looked like purchases, and an unknown gain showed as 0.
- r5: a yearly bill was spread over six months; a card with no new statements kept old subscriptions "repeating".
- r6: a missing space in the intro text; the numbers were right first time.

## Lessons

- `src/lib` files must not import another lib file at runtime: Next rejects `./x.ts` and node's test runner needs it. Pass the function in, or use `import type`.
- `next build` sometimes fails with "next/font/google queries have exactly one entry". It is a font download failure: build again.
- Previews sit behind the Vercel login. Audit the page locally against a stand-in database that serves rows read with SELECT, and make it honour the `select` list.
- Check meaning, not only sums: ask what a zero, a missing month or a first-ever record would look like to the reader.
- Each account's statements end on a different day. "Nothing recorded" is not "nothing happened".
- Every page adds a sidebar line. Put it next to a different neighbour each round so the branches merge cleanly.

## Backlog

- CSV export of transactions (read-only route).
- Work costs against money paid back.
- Months of spending covered by cash.
- Savings rate by month.

## Needs the owner (data or schema)

- Charges saved in both workspaces in one early month.
- Large uncategorized rows in the shared workspace, and one month there with no records.
- Work bonuses filed as paybacks.
- Exchange rate history, to show currency moves (schema).
