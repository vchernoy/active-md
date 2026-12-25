# Examples

Real documents that show what active-md is for. Each one is plain Markdown: open it in the [playground](https://activemd.app/) or in a compatible host such as TypeBridge (Documents → Format → Markdown) and change the numbers.

Examples with numeric edits and sliders use the readable syntax (0.6.0); the readable controls example also shows the legacy `:input` spelling. **Needs** is the earliest ActiveMD release with every feature an example uses, with the feature that sets it. The 1-million-records example's formatted boxes use a `step` that doesn't reach their starting value, which formatted boxes allow since 0.19.2. The quiz also needs `quizManifest: true` in the host for Start / Check / Retake.

Every example is rendered in CI (`packages/remark/test/examples.test.ts`) and must have no errors or warnings. The Playground's Examples picker lists them in the order below, grouped by these headings.

## Tech

| Example | What the reader changes | Needs |
|---|---|---|
| [How long will it take to fetch 1 million records?](api-throughput.md) | Concurrency, latency, page size and the rate limit; when more concurrency stops helping, with a meter of the rate limit in use and the concurrency that reaches it | 0.19.2 (box `step`) |
| [Will our queue recover after an outage?](queue-recovery.md) | Incoming traffic, worker capacity and outage duration; recovery time with live equations | 0.6.0 |
| [Which monitor, which cable?](monitor.md) | Resolution, size, refresh rate and color depth; pixel density, a screen-shape rectangle, and data rate against DisplayPort links in a bar chart | 0.21.0 (records) |
| [How much will my LLM API cost?](llm-token-cost.md) | Requests per day, prompt and reply lengths, and prices per million tokens. Compare 30-day costs and savings from shorter prompts or replies. | 0.18.2 (`format=int` box) |

## Finance

| Example | What the reader changes | Needs |
|---|---|---|
| [Compound interest](compound-interest.md) | Deposit, rate and years; the formula is worked through with the reader's numbers | 0.24.0 (live value in the pie title) |
| [Savings, year by year](savings-years.md) | Starting balance, yearly addition, growth rate and number of years; each year is a record made from the last by one function, and a generated table, stacked columns and a line chart show as many years as asked for | 0.24.0 (line chart); 0.23.0 (table and bars) |
| [Where the money comes from](stacked-bars.md) | Monthly saving, growth and fees; contributed, growth and lost to fees at 10, 20 and 30 years in stacked columns (from one record-returning function), the fees part hidden when fees are 0, and the same money as shares of 100% | 0.23.0 (stacked bars) |
| [What fees cost over time](fees-over-time.md) | Starting balance, monthly saving, growth, fees and years; a generated line chart follows the balance with and without fees and what was paid in, year by year, and hides the no-fee line when fees are 0 | 0.24.0 (line chart) |
| [Compare two fund fees](compare-fees.md) | Copy rates into A and B, swap them and compare costs on the same balance | 0.34.0 (apply) |
| [Build a two-fund portfolio](linked-allocation.md) | Presets, linked sliders, grouped results and a fee you can switch off | 0.34.0 (apply and controls) |
| [Build an ETF portfolio](etf-portfolio.md) | Choose from a catalogue, edit positions and sort by value; the saved positions accept only the catalogue's tickers | 0.38.0 (a list inside a constraint, #578) |
| [What did each lot cost?](lot-editor.md) | Load, edit and remove repeated ETF purchases by stable ID in a sorted table | 0.36.0 |
| [Track ETF purchases by lot](etf-lots.md) | Repeated purchases with Calc recipes for concat, append, removeAt and replaceAt | 0.36.0 |
| [Track individual purchases](portfolio-builder.md) | Add and undo lots in an ordered array of records | 0.36.0 (structured inputs) |
| [Which plan costs less?](plan-labels.md) | Compare prices with bilingual string labels | 0.36.0 (strings) |
| [Rebalance three assets](asset-allocation.md) | Compare fixed-length allocation presets and apply a cash deposit | 0.36.0 (array length constraints) |
| [Compare two investment plans](investment-scenarios.md) | Save and restore a baseline record for a compound growth comparison | 0.36.0 (record inputs) |
| [Loan payment](loan-payment.md) | Amount, rate and term; monthly payment, a pie of loan against interest, the first payment's split and total interest over other terms in a bar chart | 0.20.0 (`fn`) |
| [A shorter mortgage or a smaller payment?](mortgage-modules.md) | Compare 15, 20 and 30 years with one calculator bound to the same loan amount and rate | 0.37.0 (local Calc modules, #611) |
| [Which mortgage offer fits your budget?](compare-offers.md) | Save, restore and swap two loan records using atomic actions and a local payment function | 0.37.0 (local Calc modules) |
| [What will your savings buy?](real-growth.md) | Import illustrative data into a local financial library and compare nominal and real balances | 0.37.0 (local Calc modules) |
| [Loan schedule](loan-schedule.md) | Amount, rate, term and an extra monthly payment; an amortisation table and stacked bars of interest and principal from one `scan` of the years (`rows=`), one row per year until the loan is paid off, so extra payments remove rows | 0.32.0 (`rows=` on charts); 0.29.0 (record-state fold) |
| [Income tax by bracket](tax-brackets.md) | Filing status and income; each status is a record holding arrays of bracket rates and starts, the four statuses are one array, a table with one row per bracket (`rows=`), the tax, the effective rate and the rate on the next dollar (a `fold` over rows) | 0.31.0 (records holding arrays, #526) |
| [Loan decision flow](loan-flow.md) | Credit score and income; a flowchart highlights the path the applicant takes | 0.18.2 (`format=int` box) |
| [Portfolio pie](portfolio-pie.md) | Amounts of three holdings; pie charts show their shares, normalized automatically | 0.18.2 (`format=int` box) |

## Math and science

| Example | What the reader changes | Needs |
|---|---|---|
| [Dropping a stone](free-fall.md) | Short drops including the Sun; relativistic speeds near stars, dwarfs and black holes | 0.23.0 (`if … then … else`) |
| [Transform a point in the plane](matrix-calculator.md) | Apply a two-by-two matrix to a point and inspect the determinant | 0.36.0 (nested array inputs) |
| [Right triangle](right-triangle.md) | The two short sides: a to-scale drawing, hypotenuse, area, perimeter and both angles (`atan2`, `deg`) | 0.18.0 (triangle) |
| [Powers and roots](powers-and-roots.md) | Zero and negative bases, radio opt-in, lazy formulas and retained hidden inputs | 0.6.0 |
| [Percentages: practice](percent-quiz.md) | A discount calculator, then four seeded questions (number, single and multiple choice) that change with each new variant | 0.16.0 (`pct`; seeded quiz 0.8.0) |
| [Visuals](visuals.md) | A guess on a number line, a meter, tone, a rain grid, and a ladder triangle whose angle is toned, metered and checked against the one-in-four rule | 0.18.0 (visuals) |

## Toy examples

| Example | What the reader changes | Needs |
|---|---|---|
| [Which phone plan is cheaper?](compare-plans.md) | Monthly data use and both plans' prices; both bills in a bar chart, the verdict, and a number line with the break-even point | 0.18.0 (number line) |
| [Five phone plans, one table](phone-plans.md) | Monthly data use; every plan's bill from one array of records, a table and a bar chart with one row per plan (`rows=`), the cheapest plan and how many plans cover the usage | 0.32.0 (`rows=` on charts); 0.28.0 (arrays of records), 0.30.0 (`rows=`, #517), 0.31.0 (`fold` over records) |
| [Split the bill](split-the-bill.md) | Bill, a tip radio with a custom amount shown only when chosen, and number of people; what rounding each share up adds to the tip | 0.9.0 (constant default) |
| [Splitting a trip](splitting-trip.md) | Radio travel choices, a room-rate menu synchronized with a number box; lodging, total and per-person share | 0.18.2 (`format=int` box) |
| [Pancakes for any number of people](recipe-scaler.md) | Servings; the ingredient table rescales | 0.6.0 |
| [Running pace](running-pace.md) | Distance and time; pace, speed, times at the same pace over other distances in a table and a bar chart, and a Riegel marathon estimate | 0.22.0 (records from `fn`) |
| [How fast are my long runs?](long-runs.md) | The shortest run that counts as long; the average pace of those runs, week by week in a table and a line chart, with a dash and a gap where no run is long enough | 0.38.0 (`none`, #547) |
| [What do I need on the final?](final-exam.md) | Four quiz scores, the final's weight, a target grade and a passing score; the quiz average, best and worst, how many passed, the score needed on the final, also with the lowest quiz dropped, and the quizzes in a bar chart | 0.23.0 (arrays) |
| [What an appliance costs to run](electricity-cost.md) | An appliance select with a custom power box shown only when needed, hours a day and price per kWh; yearly costs compared in a bar chart | 0.20.0 (`fn`) |
| [Budget bars](budget-bars.md) | Income and costs; bar charts on one scale, a negative balance and a fixed `max` | 0.18.2 (`format=int` box) |
| [A month's budget in one table](household-budget.md) | Pay, an hourly rate and four costs; one table row per budget line, amounts with a `$` in front (costs negative, the sign before the `$`), hours of work with a unit after the number, and a table title kept for screen readers only under a heading | 0.37.0 (column `prefix`/`suffix`, `caption=hidden`, #607) |

## Controls and syntax

| Example | What it shows | Needs |
|---|---|---|
| [Compact savings calculator](compact-calculator.md) | A bordered calculator group containing controls, labelled outputs, a pie, assumptions and a link | 0.38.0 (#681) |
| [Readable edit and slider controls](readable-controls.md) | Accessible names, inline and standalone controls, and the legacy `:input` spelling | 0.18.2 (`format=fixed:2` box) |
| [Build a watchlist](string-controls.md) | String edits, single and multiple selection | 0.36.0 (#598) |
| [Pick a ticker and a label color](ticker-choice.md) | String and record choices with atomic button actions | 0.36.0 (string inputs) |
| [Build a small Calc library](calc-standard-library.md) | Reuse four local functions to measure the effect of return order on withdrawals | 0.34.0 (edit prefix) |
| [Delivery select](select-control.md) | A numeric select list synchronized with a number box | 0.10.0 (option labels) |
| [Which deposit term?](deposit-terms.md) | A finite input domain (`input term = 12 in terms`) bound to a radio, so only listed terms are accepted, and two assertions that check the rate table at render | after 0.38.0, unreleased (`all` #699; finite domains and `assert` since 0.35.0) |
| [Delivery radio](radio-control.md) | Radio options with named constants and `{{value}}` labels | 0.10.0 (option labels) |
| [Bike rental with independent checkboxes](numeric-checkboxes.md) | One inline discount and two grouped extras, each with its own 0/1 input | 0.33.0 (numeric checkboxes) |
| [Extras for an order](order-extras.md) | A checkbox group bound to one array input; the count, sum, a membership test and the most expensive extra follow the chosen boxes | 0.26.0 (checkbox groups) |
| [Portfolio split](portfolio-split.md) | A slider without its own number (`output=none`); the author formats the values, and a pie of the whole portfolio | 0.16.0 (`pct`, `share=`) |
| [Generous container fences](generous-fences.md) | Conditions combined with `and`, and a callout inside a longer outer fence | 0.6.0 |
