# Examples

Real documents that show what active-md is for. Each one is plain Markdown: open it in the [playground](https://vchernoy.xyz/active-md/) or in a compatible host such as TypeBridge (Documents → Format → Markdown) and change the numbers.

Every example uses the readable edit and slider syntax (0.6.0). **Needs** is the earliest ActiveMD release with every feature an example uses, with the feature that sets it. API throughput's formatted boxes use a `step` that doesn't reach their starting value, which formatted boxes allow since 0.19.2. The quiz also needs `quizManifest: true` in the host for Check / Retry.

Every example is rendered in CI (`packages/remark/test/examples.test.ts`) and must have no errors or warnings. The Playground's Examples picker lists them in the order below.

## Everyday calculators

| Example | What the reader changes | Needs |
|---|---|---|
| [Compound interest](compound-interest.md) | Deposit, rate and years; the formula is worked through with the reader's numbers | 0.18.2 (`format=int` box) |
| [Loan payment](loan-payment.md) | Amount, rate and term; monthly payment, a pie of loan against interest, the first payment's split and total interest over other terms in a bar chart | 0.19.0 (blocks) |
| [Which phone plan is cheaper?](compare-plans.md) | Monthly data use and both plans' prices; both bills in a bar chart, the verdict, and a number line with the break-even point | 0.18.0 (number line) |
| [Split the bill](split-the-bill.md) | Bill, a tip radio with a custom amount shown only when chosen, and number of people; what rounding each share up adds to the tip | 0.9.0 (constant default) |
| [Splitting a trip](splitting-trip.md) | Radio travel choices, a room-rate menu synchronized with a number box; lodging, total and per-person share | 0.18.2 (`format=int` box) |
| [Pancakes for any number of people](recipe-scaler.md) | Servings; the ingredient table rescales | 0.6.0 |
| [Running pace](running-pace.md) | Distance and time; pace, speed, times at the same pace over other distances in a table and a bar chart, and a Riegel marathon estimate | 0.17.0 (bars) |
| [What an appliance costs to run](electricity-cost.md) | An appliance select with a custom power box shown only when needed, hours a day and price per kWh; yearly costs compared in a bar chart | 0.18.2 (`format=int` box) |
| [Which monitor, which cable?](monitor.md) | Resolution, size, refresh rate and color depth; pixel density, a screen-shape rectangle, and data rate against DisplayPort links in a bar chart | 0.18.0 (shape) |

## Science and geometry

| Example | What the reader changes | Needs |
|---|---|---|
| [Dropping a stone](free-fall.md) | Height and a planet (or custom gravity): fall time, landing speed and fall times on four worlds in a bar chart | 0.17.0 (bars) |
| [Right triangle](right-triangle.md) | The two short sides: a to-scale drawing, hypotenuse, area, perimeter and both angles (`atan2`, `deg`) | 0.18.0 (triangle) |
| [Powers and roots](powers-and-roots.md) | Zero and negative bases, radio opt-in, lazy formulas and retained hidden inputs | 0.6.0 |

## Practice and quizzes

| Example | What the reader changes | Needs |
|---|---|---|
| [Percentages: practice](percent-quiz.md) | A discount calculator, then four seeded questions (number, single and multiple choice) that change with each new variant | 0.16.0 (`pct`; seeded quiz 0.8.0) |

## Engineering estimates

| Example | What the reader changes | Needs |
|---|---|---|
| [API throughput and rate limits](api-throughput.md) | Concurrency, latency, page size and the rate limit; when more concurrency stops helping, with a meter of the rate limit in use and the concurrency that reaches it | 0.19.2 (box `step`) |
| [Queue recovery](queue-recovery.md) | Incoming traffic, worker capacity and outage duration; recovery time with live equations | 0.6.0 |

## Charts and visuals

| Example | What the reader changes | Needs |
|---|---|---|
| [Portfolio pie](portfolio-pie.md) | Amounts of three holdings; pie charts show their shares, normalized automatically | 0.18.2 (`format=int` box) |
| [Budget bars](budget-bars.md) | Income and costs; bar charts on one scale, a negative balance and a fixed `max` | 0.18.2 (`format=int` box) |
| [Loan decision flow](loan-flow.md) | Credit score and income; a flowchart highlights the path the applicant takes | 0.18.2 (`format=int` box) |
| [Visuals](visuals.md) | A guess on a number line, a meter, tone, a rain grid, and a ladder triangle whose angle is toned, metered and checked against the one-in-four rule | 0.18.0 (visuals) |

## Controls and syntax

| Example | What it shows | Needs |
|---|---|---|
| [Readable edit and slider controls](readable-controls.md) | Accessible names, inline and standalone controls, and the legacy `:input` spelling | 0.18.2 (`format=fixed:2` box) |
| [Delivery select](select-control.md) | A numeric select list synchronized with a number box | 0.10.0 (option labels) |
| [Delivery radio](radio-control.md) | Radio options with named constants and `{{value}}` labels | 0.10.0 (option labels) |
| [Portfolio split](portfolio-split.md) | A slider without its own number (`output=none`); the author formats the values, and a pie of the whole portfolio | 0.16.0 (`pct`, `share=`) |
| [Generous container fences](generous-fences.md) | Conditions combined with `and`, and a callout inside a longer outer fence | 0.6.0 |
