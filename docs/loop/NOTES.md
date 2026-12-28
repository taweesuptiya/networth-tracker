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
| 7 | loop/r7-savings | Savings: earned, spent and kept by month, cash cover | PASS | 2 |
| 8 | loop/r8-work-costs | Work costs: what was paid against what came back | PASS | 1 |
| 9 | loop/r9-export | Export: yearly CSV files | PASS on made-up rows | 1 |
| 10 | loop/r10-unsorted | Unsorted: rows with no category, with clues | PASS | 1 |
| 11 | loop/r11-coverage | Missing statements: records by account and month | PASS | 1 |
| 12 | loop/r12-places | Places: spending by shop or restaurant | PASS on larger payments | 1 |
| 13 | none | Regular bills due soon | DROPPED: too few regular bills to be useful | 0 |
| 14 | loop/r14-menu | Menu scrolls on short screens | PASS, needed once more pages go live | 1 |
| 15 | loop/r15-loan | Loan payoff: end date, extra payments, rate rises | PASS | 1 |
| 16 | loop/r16-tax-funds | Tax funds: Thai ESG and RMF orders against yearly limits | PASS | 1 |
| 17 | loop/r17-people | People: money sent to and received from each person | PASS on numbers and tests | 1 |
| 18 | loop/r18-all-together | Every passed branch combined, for one preview | PASS | 1 |
| 19 | r3, r4, r7, r16, r17 | Review fix: pages went blank in January | PASS with the clock set to January | 1 |
| 20 | loop/r20-sort-it | Unsorted recommends a category, saves on a button, undoes | PASS | 1 |
| 21 | loop/r21-bills | Bills due, mark a card bill paid, undo | PASS | 1 |
| 22 | loop/r22-household | Household: who paid in, shortfall, next steps | PASS | 1 |
| 23 | loop/r23-trip | Trip cost, bookings, plan the next one | PASS | 2 |
| 24 | loop/r24-together | Rounds 20 to 25 combined | PASS | 1 |
| 25 | loop/r25-set-aside | Saved twice sets the extra copy aside, with undo | PASS | 3 |
| 26 | loop/r26-review-queue | Review queue: answer flagged rows one question at a time, with undo | PASS | 2 |
| 27 | loop/r27-big-costs | Big costs: what to set aside each month, saved as a goal | PASS | 1 |
| 28 | loop/r28-goals | Goals: monthly plan, and a goal from any trip estimate | PASS | 2 |
| 29 | loop/r29-what-if | What if: two changes compared with the long-term plan | PASS | 2 |
| 30 | loop/r30-todo | What to fix next, on the dashboard (includes r26) | PASS | 1 |
| 31 | loop/r31-five-together | Rounds 26 to 30 combined | PASS | 1 |
| 32 | loop/r32-work-costs-fix | Work costs: refile paybacks and costs, copy the list to claim | PASS | 1 |
| 33 | loop/r33-subscriptions-fix | Subscriptions: what stopping some would save, refile the rest | PASS | 1 |
| 34 | loop/r34-accounts-fix | Rows without an account, and statements to look for | PASS | 2 |
| 35 | loop/r35-together | Rounds 26 to 34 combined | PASS | 1 |
| 36 | loop/r36-rule-ideas | Import rules suggested from how payees are filed, with undo | PASS | 2 |
| 37 | loop/r37-cash-ahead | Cash day by day to the end of next month, lowest point | PASS | 1 |
| 38 | loop/r38-together | Rounds 26 to 37 combined | PASS | 1 |
| 39 | loop/r39-owed | Lent and borrowed: say what large payments were, record repayments | PASS | 3 |
| 40 | loop/r40-balances | Check hand-typed balances in one place | PASS | 1 |
| 41 | loop/r41-together | Rounds 26 to 40 combined | PASS | 1 |
| 42 | loop/r42-todo-more | Loans, balances, rules and cash in What to fix next (includes r41) | PASS | 1 |
| 43 | loop/r43-dashboard-fit | Dashboard figures stay inside their cards | PASS | 2 |
| 44 | loop/r44-together | Rounds 26 to 43 combined | PASS | 1 |
| 45 | loop/r45-budget-reset | Budget ahead against real spending, line by line, with undo | PASS | 3 |
| 46 | loop/r46-together | Rounds 26 to 45 combined | PASS | 1 |
| 47 | loop/r47-plan-restart | Restart the projection from today, with undo; dashboard keeps its history; missed milestones say so | PASS | 3 |
| 48 | loop/r48-together | Rounds 26 to 47 and 49 combined | PASS | 1 |
| 49 | loop/r49-review-now | Monthly review starts at this month, and keeps tracking changes out of net worth | PASS | 2 |
| 50 | loop/r50-tax-card | Dashboard tax card shows funds really bought | PASS | 2 |
| 51 | loop/r51-together | Rounds 26 to 50 combined | PASS | 2 |
| 52 | loop/r52-year | The year in review, with what to settle before it ends | PASS | 3 |
| 53 | loop/r53-together | Rounds 26 to 52 combined | PASS | 1 |
| 54 | loop/r54-long-plan | Long-term plan says when returns cover costs, and can start from today | PASS | 1 |
| 55 | loop/r55-together | Rounds 26 to 54 combined | PASS | 1 |
| 56 | loop/r56-due-dates | Debts page says when a card is paid or its due date has passed | PASS | 2 |
| 57 | loop/r57-together | Rounds 26 to 56 combined | PASS | 1 |
| 58 | loop/r58-join-categories | Join categories saved under two names, with undo | PASS | 1 |
| 59 | loop/r59-together | Rounds 26 to 58 combined | PASS | 1 |
| 60 | loop/r60-all-pages | One searchable list of every page, on top of rounds 26 to 58 | PASS | 1 |
| 61 | loop/r61-dark-buttons | Readable buttons in dark mode, darker faint text, named form fields, phone fit | PASS | 2 |
| 62 | loop/r62-together | Rounds 26 to 61 combined | PASS | 1 |

After round 6 the owner lifted the five-feature limit for 25 Dec 2026 only.

## Audit log: what failed first

- r2: with 6 months chosen, the earlier period reached back before the first records. Now it says so.
- r3: a loan's budget is the whole payment, but only its interest was counted. Whole payments are now compared.
- r4: holdings first recorded this year looked like purchases, and an unknown gain showed as 0.
- r5: a yearly bill was spread over six months; a card with no new statements kept old subscriptions "repeating".
- r6: a missing space in the intro text; the numbers were right first time.
- r7: said nothing about uncategorized spending, some of which is card bills that may be counted twice.

## Lessons

- `src/lib` files must not import another lib file at runtime: Next rejects `./x.ts` and node's test runner needs it. Pass the function in, or use `import type`.
- `next build` sometimes fails with "next/font/google queries have exactly one entry". It is a font download failure: build again.
- Previews sit behind the Vercel login. Audit the page locally against a stand-in database that serves rows read with SELECT, and make it honour the `select` list.
- Check meaning, not only sums: ask what a zero, a missing month or a first-ever record would look like to the reader.
- Each account's statements end on a different day. "Nothing recorded" is not "nothing happened".
- Every page adds a sidebar line. Put it next to a different neighbour each round so the branches merge cleanly.
- When the page and the check disagree, find out which is wrong before changing either. Twice the check was wrong: SQL text joined to a null is null, and test rows left out loan principal.
- Same wording is not proof. Say "confirmed" only when a second record agrees, such as the card's own statement.
- Amounts that share odd satang often belong to the same claim.
- GitHub's public API allows 60 calls an hour. Check previews in one batch at the end.
- Never edit or load the Upload page for a feature: it reads saved PDF passwords.
- Every sidebar slot now has a new line. Link later pages from a related page instead, or the branches will conflict.
- To test on many real rows, load them from the query result in the session log.
- Test the branches merged together too: the menu only broke with all the new links in it.
- Check a projection with a closed formula in SQL, not the same month by month loop.
- Check what earlier rounds already show before building. "What moved net worth" was dropped because round 4 has it.
- Tax limits live in src/lib/tax-funds.ts by year. Add each new year after checking the rules.
- A green local build is not a green preview. Rounds 11 and 14 failed on Vercel; both passed when rebuilt with no code change, so it was a one-off.
- Supabase returns 1,000 rows at most per read. Use fetchAllRows for transactions.
- Test pages that say "this year" with the clock set to early January.
- Ideas dropped: spending by card (too many rows have no account), what moved net worth (round 4 has it).
- Rounds 2 to 18 went live on 25 Dec 2026.
- Owner's direction, 26 Dec 2026: every page should help fix what it finds. Saving happens only on the owner's button press, with undo. Previews use the real data.
- Save guards: update only while the row still holds the values shown, then check one row changed.
- A card bill is double counted only when that card's purchases are saved. Check that before advising to refile it: here they were not.
- Files check out with CRLF on Windows: read with universal newlines in edit scripts.
- Large rows with no category distort averages. Leave them out and say so.
- Test a fix on the full set of rows, then look at what the page shows afterwards. Setting copies aside freed their partners to match other purchases, which a one-row test missed.
- Check how much of the live data the local copy holds before trusting a number from it.

- Rounds 20 to 25 went live on 26 Dec 2026.
- A commit already built as a preview reports success at once. After going live, look for the Production deployment of that commit.
- Raw SQL sees every workspace. Filter to the owner's two before comparing with a page.
- A route that starts with another route's name (/review-queue and /review) lights up the wrong menu line.
- After renaming a page, tsc may complain about old files in .next/types. Rebuild before believing it.
- When a page and the check differ by one row, look for that row: here it was a charge saved in both workspaces.
- Push one branch at a time. Several at once got no Vercel builds, and GitHub says "pending" both while building and when no build exists.
- The stand-in database must honour every filter a page uses. It ignored "is not null" once and a page failed for no real reason.
- "Add all" must leave out anything that goes against a choice the owner already made.
- A suggested rule can't split a loan payment. Leave those rows out.
- Undo must restore every column the save touched, dates and review flags included.
- When a page answers something another page also asks, clear it in both places.
- Look at pages at 1024px too, not only wide and phone: that is where the dashboard figures spilled out.
- Averages: leave out a first month whose records begin late, and compare with the usual month too, or a cost that began partway through looks too low.
- A total must include the rows a list hides.
- Dropped: a page to tidy categories. Aliases already merge the names; only a few rows are left.
- Every page passed at 1024px and 375px in round 46. Prove such a check works by breaking a card on purpose first.
- Never link node_modules into a side checkout. Build the branch in the repo instead.
- A page that moves the plan's start has to be checked on every page that loops over plan months. The dashboard lost its history that way.
- A one-day jump in net worth of more than a fifth is a change in what is tracked, not a gain or loss.
- A card built from planned figures must not be worded as if it happened. Use the saved orders.
- Dashboard branches all touch the imports at the top of page.tsx; add new ones beside the lib imports.
- Transfers with the category Investment and no target workspace are money that left the books. Leave them out and the year looks far richer than the cash.
- The test copy ages. When SQL and the page differ, compare the newest created_at first.
- Reading the live pages in full found more real faults than new ideas did. Do that sweep first.
- Don't pair a debt with a person because the amounts match. Check everything else sent to and from them; it may be family.
- `src/lib/debt.ts` uses the `@/` alias, so tests can't load it. Put new tested logic in its own file.
- Saved category names (aliases) apply only to uploaded statements. Rows added any other way keep the old name.
- The people page skips the user by matching the sign-in email, so the test sign-in shows them as a person. Not a fault.
- A new page must be added to `src/lib/pages.ts`, or `tests/pages.test.ts` fails.
- Check pages in dark mode too: `globals.css` remaps colours with `!important`. Use `--on-fill` for text on a filled button.
- Run `npm audit --omit=dev` and the database's own checks now and then. Package updates need the owner's OK.
- r63-next-update: Next.js 16.2.4 to 16.5.3, PASS and live on 26 Dec 2026 with the owner's OK. Previous live commit was 261a372. All pages gave the same text before and after, and saving, page changes, charts and PDF reading were checked.
- r64-together: every round so far on top of that update, 244 tests pass.
- For a framework update, record every page's text before and after and compare. Also test PDF reading in a real build, since tests do not cover it.
- Still flagged by `npm audit`, waiting for the owner's OK: ws, tar, es-toolkit, brace-expansion, source-map-js, semver, baseline-browser-mapping.
- All rounds up to 64 went live on 27 Dec 2026 with the owner's OK (`8819998`). Previous live commit was 04270bc. Start new branches from origin/main.
- r65-income: `/income`, PASS. Sources, pay changes, and income rows that may be refunds or paybacks.
- r66-reach: `/reach`, PASS. Holdings by how fast they turn into cash, and where an amount could come from.
- r68-late-pay: PASS. In the first weeks of a month, last month's pay and card rows are not saved yet. Pay counts if only the newest month is missing, and usual spending skips a newest month under half the usual.
- r70-late-month: PASS. Shared `LateMonthNote` on seven pages when the newest full month looks unfinished.
- r71-together: all of the above on the live version.
- Lesson: view every page with the clock moved into the next month or year. Nothing crashed, but the numbers were wrong.
- Lesson: records arrive 10 to 40 days late, so a "this week" page would mislead. Dropped.
- Lesson: use `components/page-parts.tsx` for cards and tables instead of copying them.
- r72-loan-rate: `/payoff` compares a bank's offer with the present loan, PASS. It must still answer when the payment falls short of the interest, because that is when the offer matters most.
- r73-together: r65, r66, r68, r70 and r72 on the live version.
- r74-income-todo: the dashboard's to-do list now asks about income that may be a refund, PASS. It is built on r73-together, so it is also the newest combined preview.
- r75-late-two-months: pay, usual spending, cash cover, goals and the restart plan stay right in a new year with two late months, PASS on the second try. The first try judged a month unfinished by its spending and dropped a complete, quiet one; count records instead. Built on r74, so it is the newest combined preview.
- Lesson: compare every page with the version before under today's clock too. That is what caught the first try.
- r76-new-year: 2027 tax fund limits (Thai ESG back to 100,000, held 8 years; retirement 500,000), PASS. Sources: Thai SEC, PwC, Kasikorn Asset Management, Bangkok Post, checked 27 Dec 2026. Look for an extension early in 2027. Built on r75, so it is the newest combined preview.
- r77-touch: phone fixes, PASS. 16px fields and bigger buttons on touch screens only, account names readable, three tables that hid their amount column now scroll, a stray character removed. Built on r76, so it is the newest combined preview.
- Lesson: page-level overflow checks miss content cut off by `overflow-hidden`. Check element edges, and look at screenshots.
- r78-error-page: an error page with Try again, a not-found page, and no more treating a failed read as empty, PASS. Before this, a database outage showed the new-user welcome, its button could add a second pair of workspaces, a failed plan load showed the default plan ready to save, and the nightly job could save a net worth of 0. Tested by failing each of 13 tables in turn across 25 pages. The nightly job's change is tested by type check and reading only. Built on r77, so it is the newest combined preview.
- Lesson: every `const { data } = await` needs its error read. Statement import and some server actions still ignore theirs; check those next.
- r79-import-reads: the statement import stops and retries next run when accounts, rules or past imports can't be read, PASS by tests, build and reading. Not run for real: it needs the service key and Gmail. Built on r78, so it is the newest combined preview (r65 to r79).
- Live 27 Dec 2026: everything up to r79 (`fd5aa1f`), approved by the owner. To go back: `8819998`. New rounds branch from main again.
- r80-safe-edits (off main): edits and deletes read everything first and stop if they can't, PASS. Before this, a failed account lookup while changing a linked transfer deleted the real bank row on the other side, a failed match lookup added a second deposit, a deleted purchase could keep its units, and single-row edits hid their errors. Tested in the page against the stand-in: refused delete, purchase units taken back, app-made copy removed, real row kept for a look. No sign in the live data that it had happened.
- Lesson: read, decide, then write. A row whose owner can't be worked out is kept, never deleted.
- Still to check: ignored read errors in the set-aside, owed, save-goal and accounts actions and in price-refresh; import linking failures are not reported.
- r81-safe-names (on r80, so the newest combined preview): replacing a category name updates it in place, a price is left alone when its history can't be read, and six buttons that hid a failed save or delete now show it, PASS. Tested in the page with saves refused, except the password list and the price job, which are checked by type check and reading.
- r82-why-changed (on r81, so the newest combined preview): `/why-changed` splits each month's change in what you own into prices, holdings bought, cash and typed values, and names holdings whose price can't be followed, PASS. All 11 months equal separate SQL; one-month workspaces say so.
- r83-catch-up (on r82, so the newest combined preview, r80 to r83): Upload and the dashboard list point out unlocked statements that were never checked against the records, with one button that looks back far enough to reach them all, PASS. The count and oldest date equal SQL. The button was not pressed: it runs the real import.
- Lesson: a preview address label can't pass 63 characters, so `rN-<slug>` must be 14 characters or fewer. r74, r75, r79 and r82-why-changed were too long; r82 is also pushed as `r82-why`.
- r84-links (on r83, so the newest combined preview, r80 to r84): a transfer whose other side can't be saved is put on "Needs a look", in uploads and in the daily import, PASS by tests, build and reading. Not run against a real import.
- r85-past (on r84, so the newest combined preview, r80 to r85): Projection says when the plan starts and links to Budget and Monthly review for earlier months, PASS. Before this round, 43 pages were compared with the live version: only the expected text differed.
- r80 to r85 went live on 27 Dec 2026 with the owner's OK (main 57bb2b6, build success). Previous live commit was fd5aa1f. Later rounds start from main and are previews only.
- r86-simple (on the live version): menu cut to the dashboard, four main pages (/own, /money, /ahead, /records) and a search. Each main page gives one answer per tool with what to do; the dashboard shows the key ones. PASS: every figure matches its full tool, 42 of 43 pages unchanged apart from the new way back, failed reads never show a figure, phone width fine.
- Direction from the owner, 27 Dec 2026: simplify, no new pages, cut nothing. Fold new work into the dashboard and the four main pages.
- Lesson: a cancelled failure test leaves its FAIL switch on. Remove it before looking at pages.
- Lesson: the test copy is from 26 Dec, so a difference from live SQL can be a newer record. Look before blaming the code.
- Run heavy steps one at a time at low priority; the owner may be using the computer.
- r87-repeats (on r86, so the newest combined preview): the dashboard no longer asks for the same fix twice, tools have one way back, and the allocation chart shows its shares in the legend, PASS. Every page compared with r86: only those changes.
- r88-guide (on r87, so the newest combined preview): the help guide has one step per menu item with a link to it, Upload and Transactions lead Records, old page numbers and names are gone, PASS.
- r89-short (on r88, so the newest combined preview): the dashboard is a quarter shorter. Holdings and next month's cash flow are folded, the month cards share a row on phones, and the summary names the workspaces it covers, PASS.
- r90-january (on r89, so the newest combined preview): the dashboard, Money in & out and Plan ahead warn when last month is not all saved yet. The dashboard, Monthly review and Quick add use the Thai date, not UTC, which was a day behind until 7am. Checked with the clock at today, 1 Jan 02:00 and 3 Jan, PASS. Left alone: the daily refresh job and the snapshot backfill still use the UTC month (they write data).
- r91-lists (on r90, so the newest combined preview): eight long pages show their first rows with a Show all button (`first-rows.tsx`). Hidden rows stay on the page, and a bulk button opens the whole list before it asks. All 47 pages checked at phone width: none scrolls sideways, PASS.
- r92-fit (on r91, so the newest combined preview): the dashboard's empty columns now hold Cash flow, Tax funds, Milestones and Goals, so it is shorter again. In December the tax fund lines say how many days the tax year has left. "No goals saved" is said once, PASS.
- r93-cash (on r92, so the newest combined preview): the dashboard's Cash flow card counted two similar paybacks as monthly income, which Cash ahead never did. Paybacks are now left out, and the card links to Cash ahead, PASS. Lesson: when two places forecast the same thing, compare their rows, not only their totals.
- r94-month (on r93, so the newest combined preview): the dashboard and Monthly review disagreed on the running month, because the review cards skipped money sent to another workspace, and both let borrowed money pass as income and savings. `month-kept.ts` now holds one rule, and money moved in or out is shown on its own line. Every month matched separate sums from the raw rows, PASS.
- r95-actual (on r94, so the newest combined preview): Projection worked its actual savings out from cash flow, which went below zero because money invested was left out, and built its actual total on top. Both rows now use the saved month-end values through `actual-worth.ts`, shared with the dashboard. The income variance no longer counts money moved in. Every month matched the raw rows, PASS.
- r96-marriage (on r95, so the newest combined preview): the dashboard headline left debts out without saying so; it now shows the figure after debts and links to Debt & Equity. The Marriage projection built savings up from its plan's starting balance; it now works back from today's cash, and its total matches the dashboard. Its income variance keeps money moved in, because that plan budgets for it. PASS.
- Lesson: page comparisons only ever covered Personal. Record every page as Marriage too.
- r97-past (on r96, so the newest combined preview): Monthly review had its own rule for past net worth and disagreed with the dashboard; it now uses `actual-worth.ts`. Estimates start from the nearest known month and count loan principal as cash gone, which corrects r96's Marriage savings. Marriage's review compares its target with worth after debts. A loss in the end-of-life plan no longer earns a tax refund. PASS.
- Lesson: `net` leaves loan principal out, so it moves worth after debts, not cash. My own r96 check made the same mistake as the code; check from the raw amounts, not from the code's idea of net.
- r98-plan (on r97, so the newest combined preview): only Personal's plan could be restarted. The Marriage projection now says when its plan is over a tenth away from the records, fills in today's figures as a preview, and saves with Undo. The plan can hold investments and pays the loan down (optional fields in the saved plan, no schema change; older plans work as before). Marriage's dashboard chart and Projection total are after debts, like its plan. Saving, going back and undoing tested on the stand-in, PASS.
- r99-phone (on r98, so the newest combined preview): on phones the dashboard's charts are folded (`phone-fold.tsx`), each closed row giving its answer; a quarter shorter, desktop unchanged. The note that a plan has drifted now covers Personal too, by the chart, and is no longer repeated under Milestones. PASS.
- r100-tools (on r99, so the newest combined preview): measured every page at phone width. The four main pages fit in a screen and a half or less. Long lists on Rules to add, Accounts (rules), Work costs, Income and Subscriptions now show their first rows with "Show all". "Add all rules" lists every rule and asks before saving. Still long on a phone: Transactions, Monthly review, Projection, What if. PASS.
- r101-long (on r100, so the newest combined preview): on phones, Monthly review folds earlier months under their headline, both Projection settings boxes start folded so the forecast shows first, and What if folds its second change unless it's in use. `PhoneFold` gained `startOpen` and `inGrid`. Desktop unchanged. First version of the folded month row left out moved money, so it didn't add up to the headline; fixed, and all 23 months checked. Transactions left as it is: a paged, searchable list. PASS.
- r102-eol (on r101, so the newest combined preview): "Start from today" on the long-term plan ignored debts. It now starts from worth after debts and carries recorded loans with their payment and rate (cards only lower the start; with no recorded loan the plan keeps its own). What if links straight to it. Failed saves were silent on that page; now shown. "Put the old plan back" also restores the saved plan after later edits. Both plans matched a separate calculation, PASS.
- Lesson: a comparison with what's owned must say before or after debts; check every "today" figure for this.
- r103-debts (on r102, so the newest combined preview): checked every worth figure for before or after debts. Goals measured against net worth (dashboard, Goals, summary) and the Marriage milestone progress now count debts. Personal's plan note and Restart the plan say "before debts", and the Debt & Equity line says its figure is what is owed. The goals summary no longer says "short" for goals that aren't saved for monthly. Goals tried with made-up rows on the stand-in only, PASS.
- r104-january (on r103, so the newest combined preview): ran every page as 2 January 2027. Monthly review's savings rate is now everything kept out of everything earned (it averaged monthly rates, so one month with almost no pay saved swamped it), and such a month has no rate of its own. The long-term plan is compared part-way through the year instead of with its year end, and a restart in the first half of a year begins that year. The budget line names its year, and an unchanged net worth says "No change". Checked in December and January, PASS.
- Lesson: rerun with the January clock whenever a page compares with a month or year.
- r105-top (on r104, so the newest combined preview): the top of the dashboard is tighter on a phone (one-line title and buttons, the month and moved money said once), so "What to fix next" and its first button are on the first screen. The price refresh details no longer open wider than a phone (styled only, not opened in a test). Desktop unchanged, PASS.
- r106-due (on r105, so the newest combined preview): "What to fix next" lists the tax fund deadline from 17 December, for someone who bought these funds this year and has room left. It says which part of the total is a guess and how much names no fund. Gone on 1 January. Checked against the orders one by one, PASS.
- Lesson: when a total includes guessed rows, a to-do built on it must say so.
- r107-lines (on r106, so the newest combined preview): reread the four main pages. Lines about one workspace now name it (Budget ahead, Categories). Cash ahead says how many days of spending its lowest point covers and is flagged under a week. Money within reach says when most of it is one typed value. The tax funds line says which part is a guess. Cash ahead explains that a newest month with under half the usual is left out, PASS.
- Lesson: usual spending drops an incomplete newest month, so a separate check has to do the same.
- r108-income (on r107, so the newest combined preview): a payment whose category says nothing can now be answered on Income as income, paid back, or own money moved, with undo. Money named bonus is split into likely pay and what matches a work cost, as Work costs already did. Answers and undo tried on the copy, PASS.
- Lesson: check that each to-do can be finished for every row it counts, not only the easy ones.
- r109-order (on r108, so the newest combined preview): rows with no account are now a to-do of their own, before uploading statements. A gap counts as possibly saved when that workspace has 10 or more rows with no account that month; the statements to-do leaves those out, and Missing statements lists them apart. The separate summary line on Records is gone, its tool stays, PASS.
- Lesson: check the order of to-dos too. One done early can make another one harm the records.
- Idea: a month when an account wasn't used can't be marked so; needs a place to save it (schema).
- r110-upload (on r109, so the newest combined preview): rows with no account are grouped by upload (same created_at and workspace, 5 rows or more). When 30% of an upload's rows point to an account and 90% of those agree, the rest are suggested there; otherwise the upload stays one group with the account left open. Only strays are still grouped by month, which mixed bank and card rows. Placing and undoing tried on the copy, PASS.
- Lesson: created_at tells which rows arrived together. Useful wherever a row's origin is unknown.
- r111-paid (on r110, so the newest combined preview): the dashboard says under the headline when part of the debt looks paid, with a link to Bills due. The to-do for that bill leads with the paid amount when it is larger than what is left, and still mentions the rest. Settling the bill on the copy cleared both, PASS.
- Lesson: a to-do's amount should be what fixing it changes, not the smallest part of it.
- r112-short (on r111, so the newest combined preview): the Household line says when costs with no category are at least a quarter of the shortfall, since some can be card bills, and its button leads to the steps on that page. The sum was checked from the rows, PASS.
- r113-claim (on r112, so the newest combined preview): the Work costs line says how much is from the last 90 days, and Ready to claim now leads that page. Recent total recounted from the rows, PASS.
- Fixed in r113, broken in r111: the paid-bill to-do added a loan due within a week to what was left of the paid bill and called it late. Paid bills and bills still due are now two to-dos.
- Lesson: r111 passed because the loan was 8 days away and the rule starts at 7. Test to-dos with a second bill just inside the window, and compare pages again when the date moves on.
- r114-cash (on r113, so the newest combined preview): Cash ahead now projects from the day most of the cash was saved (at most 31 days back). Before, an old balance was treated as today's, so the lowest point improved by a day of spending every day, and pay from last month vanished on the 1st. Pay and bills saved after the balance count once. All trailing months without statements are left out of usual spending, not only the newest. Recomputed separately, updating a balance tried on the copy, PASS.
- Lesson: run the main pages with the clock at several coming dates and compare. A figure that drifts while nothing is saved is a bug.
- r115-fair (on r114, so the newest combined preview): Cash ahead counts the same sum with no name when it came at least 4 times in six full months. A month is left out as incomplete only when little was spent before money paid back, and the usual always uses six calendar months. Recomputed separately and run at January and February dates, PASS.
- Correction to r107 and r114: the newest month then left out was complete. Its net spending was low because a lot was paid back that month. The r114 warning that cash runs out came from that and from the missing regular money.
- Lesson: before publishing an alarm, list what the estimate leaves out and check whether any of it is regular.
- r116-range (on r115, so the newest combined preview): Goals, Savings and Money within reach give a second figure for money going out without the spending that has no category, because it can be card bills counted twice and it flips short into left over. The Savings line says so too. Recomputed separately, PASS.
- Lesson: when the same idea (money out a month) appears on several pages, compare the numbers and explain the gap.
- r117-match (on r116, so the newest combined preview): an upload with no account is suggested for the card whose bill a stretch of its days adds up to, to the last satang, within 45 days before the payment. Goals, Savings and Money within reach no longer treat a confirmed bill whose purchases aren't saved as possibly counted twice. Recomputed separately, PASS.
- Correction to r116: its best case was too good, because some of those payments are confirmed bills and the only record of that spending.
- Lesson: check a what-if against what the app already knows about each row.
- r118-next (on r117, so the newest combined preview): a shop name alone no longer splits an upload between two cards, and No account says how many more rows get a likely account once the suggested groups are placed. Every suggestion pressed in turn on the copy, PASS.
- Lesson: simulate accepting every suggestion to the end. Wrong ones show up in the second step, not the first.
- Idea: match an upload together with rows already on a card to that card's bill, and show how far apart they are.
- r119-units (on r118, so the newest combined preview): Check your balances takes a fund's units, fetches its price and lets it update by itself, with Undo. Units more than 20% away from the saved value are refused. Tried on the copy with wrong and right units, PASS.
- Lesson: a value typed in by hand should offer the way to stop typing it.
- r120-when (on r119, so the newest combined preview): urgent items in What to fix next go by the days left, not the amount, and show the time left in place of "first". Only the dashboard and Records changed, PASS.
- Lesson: size decides what matters, but a date that can't be moved decides what comes first.
- r121-loan (on r120, so the newest combined preview): Cash ahead counts a loan on the day it usually leaves the bank, from past payments of the same amount, not its due date. A payment that leaves just before the end of the window was missing. Run at three dates, recomputed, PASS.
- Lesson: a due date is not a cash date. Check the last day of any forecast for what falls just outside it.
- r122-payday (on r121, so the newest combined preview): when the newest three payments came the same number of weekdays before month end, Cash ahead and the dashboard's Cash Flow both expect the next one that way. Before, one page said the 27th and the other the 29th. Forecast recomputed separately, PASS.
- Lesson: two pages giving different dates for the same event is a bug in at least one. Pay never arrives on a Sunday.
- Limit: public holidays aren't known, so pay can come a day or so earlier than shown.
- r123-target (on r122, so the newest combined preview): when the saved plan pays into a provident fund and none is among the assets, What to fix next says so and Check your balances takes its balance, with Undo. Tried on the copy, PASS.
- Known: the plan's net worth on the dashboard and the target on Monthly review differ, because the budget was saved before the plan's tax rate changed. Restarting the plan lines them up.
- Lesson: compare what the plan holds with what the records hold. A whole kind of asset can be missing without any figure looking wrong.
- Rounds 86 to 123 went live on 28 Dec 2026 with the owner's OK (main 0e8aa65). To go back: 57bb2b6.
- r124-subs (on main 0e8aa65): a card's records end at its last month with at least a quarter of the month before's rows, so a few emailed receipts no longer make subscriptions look stopped. One charge after a gap of over two months isn't a subscription. Monthly total recomputed separately, PASS.
- The test copy was brought up to date with live on 28 Dec: 5 new rows, a personal loan, one gift, new prices.
- Lesson: refresh the test copy at the start of a session. New rows of a new kind find bugs that old data can't.
- r125-owe (on r124-subs): Cash ahead, How far money reaches and the dashboard summary name money owed to people with no due date, since no forecast can place it. Only those lines changed, PASS.
- Small, not fixed: the dashboard's upcoming list uses a 90-day window that rolls over at 7am Thai time, not midnight (`ninetyDaysAgo` in src/app/page.tsx). Proved by rerunning one build with the clock moved.
- r126-date (on r125-owe): on Lent and borrowed, a personal loan can get a repayment date and amount, with Undo. The forecast counts it once (bank loans still repeat monthly), Bills due lists it, and a recorded payment comes off the planned part first. First try FAILED: recording a payment put the old balance back. Fixed, PASS on the second.
- Lesson: spreading a helper's result over a row can carry old fields along. Return only the named fields, and press the old buttons again after touching their action, not just the new ones.
- r127-steady (on r126-date): Spending, and its line on the dashboard and Money in & out, compare the months before one that isn't all saved, with a link to count it anyway. `settledDay()` in late-month.ts, two months at most. Checked with the clock at 2 January against separate sums, PASS. Today nothing changes.
- Lesson: a warning beside a wrong headline is weaker than a right headline.
- Still diluted by a late month, warned only: Budget plan's averages, Budget's year total, Savings' year rate.
- r128-budget (on r127-steady): Budget, Budget ahead and Savings leave a month that isn't all saved out of their totals, with the same "Count it anyway" link (?late=1). Savings still lists the month. Dashboard lines say "2026 before December". Shared pieces: `lateChoice`, `yearCounted`, `loadSpendingDays`. Checked today, 2 January and 10 February, PASS. Today nothing changes.
- Year in full still counts a late month, with its warning.
- r129-ruled (on r128-budget): a payment worded like a card bill no longer waits for a statement when most cards already show other payments within 35 days on both sides. It becomes a question that names the cards ruled out and what is left. One row moved, PASS.
- Lesson: "wait for X" needs a check that X hasn't already arrived.
- r130-house (on r129-ruled): Household's "pay in more a month" advice, and its dashboard line, are judged on full months that are all saved (`settled` in household.ts). The running month's costs come before the money that pays them. The advice says when uncategorised costs could close the gap. Totals still show every month. Recomputed separately, PASS.
- r131-rate (on r130-house): Year in full's "A month" column averages finished, fully saved months (`fullMonths` in year.ts); the year's totals keep every month. Monthly review's savings rate and the dashboard's average kept (goals) leave out an unsaved month (`leaveOut` in month-kept.ts). Recomputed separately, checked today and 2 Jan, PASS.
- Late months are now handled on every page that averages or compares months.
- r132-mile (on r131-rate): dashboard Milestones no longer date targets from a drifted plan. Personal uses the restarted plan (loadRestart) over 5 years; Marriage moves its plan to what is owned. The first target out of reach shows as Later. New src/lib/milestones.ts. Dates recomputed separately, PASS.
- Lesson: never leave a command that can read stdin with an empty file list (`cat $(...)`); it hangs.
- r133-whatif (on r132-mile): What if starts every line from what is owned when the long-term plan is out of date (`gap` in runPlan); the saved plan is unchanged. This can change a "money runs out" answer, not just totals. Nine futures recomputed separately, PASS.
- Idea: What if and EOL show only future money; a "today's prices" row (discounted by the plan's living-cost growth) would make the later ages readable.
- r134-real (on r133-whatif): What if says when real spending is over 10% from the plan's living costs, with a link that runs the plan on real spending (`costGap` in what-if.ts, `loadRealSpending`, same figure as Budget ahead). Three futures recomputed separately, PASS.
- Idea: the same check for pay (the plan's pay is before tax, records are after tax).
- r135-life (on r134-real): What if now has an answer line on the dashboard and Plan ahead (`life` in brief.ts): whether Personal's money lasts, from what is owned now at real spending, with the plan's pay rises and with half of them. Matches the What if page, PASS.
- r136-head (on r135-life): a line on the dashboard and Plan ahead says where net worth is in 12 months, at budget and at real spending (`heading` in brief.ts). It opens Restart the plan while the saved plan has drifted, and Projection otherwise. Recomputed separately, checked today and 2 Jan, PASS.
- r137-pay (on r136-head): when pay falls by the same amount the plan puts into a provident fund, the app says there probably is one (`pensionSign` in balances.ts): the to-do item gets an amount, Income stops calling it lower pay, and the net worth line says the fund is left out. Checked today and 2 Jan, PASS.
- Lesson: check why a figure moved before "correcting" a plan to it. Forcing the lower pay into the long-term plan would have been wrong; its pay before the fund matches the records.
- r138-fund (on r137-pay): Restart the plan used to drop provident fund payments. It now keeps them once the fund is among the assets, on top of take-home pay, and asks for the fund first when none is saved (`fundPerMonth`, `fund` in plan-restart.ts). Checked with a test fund in the local copy only, recomputed separately, PASS.
- Lesson: before a page tells people to press a button, check what that button does with what they were just told.
- r139-order (on r138-fund): the dashboard says to add a provident fund before restarting the plan, and Milestones say what leaving it out changes (`firstSooner` in milestones.ts, `nextWithFund` in plan-restart-load.ts). Dates recomputed separately, PASS.
- Lesson: text built inside a template literal is easy to break by nesting; build the sentence in its own variable first.
- r140-reach (on r139-order): Money within reach no longer counts one big typed line in its headline; the line is named beside it, and used last when an amount is asked for (`coverFrom` in reach.ts). Total recomputed from the live data, PASS.
- Lesson: in SQL, `not (x = y)` drops rows where x is null; use `is distinct from`.
- r141-plan (on r140-reach): the Budget line and page say how much of the overspend had no budget at all, and which budgeted category is furthest over (`unplanned` in budget.ts). Categories recomputed from the live data, PASS.
- Lesson: check next year's figures before telling someone to add a budget; it may already be there.
- r142-may (on r141-plan): the household savings total leaves out a month where one workspace has nothing saved but has records before and after (`gaps` in savings.ts). The month stays in the table. The year turned from kept to short. Recomputed from the live data, PASS.
- Lesson: a month that looks far better than the rest is usually missing something; check it before it goes in a headline.
- 28 Dec 2026: rounds 124 to 142 are live (main 77bf5a4; the version before is 0e8aa65). The loop is stopped at the owner's request after round 142; start again only when asked.

## Backlog




- Year in review, only if it adds something the Spending, Savings and Places pages lack.

## Needs the owner (data or schema)

- One May transfer to the shared workspace has no matching deposit there.
- Charges saved in both workspaces in one early month.
- Large uncategorized rows in the shared workspace, and one month there with no records.
- Work bonuses filed as paybacks.
- Card bills filed as spending in the shared workspace.
- Rows saved without an account since June.
- Exchange rate history, to show currency moves (schema).
