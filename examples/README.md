# Examples

Real documents that show what active-md is for. Each one is plain Markdown: open it in the [playground](https://vchernoy.xyz/active-md/) or in a compatible host such as TypeBridge (Documents → Format → Markdown) and change the numbers.

Every example uses the readable edit and slider syntax and needs ActiveMD 0.6.0 or later. Some need a later version for one feature: pie charts and `pct` formats 0.16.0, bar charts 0.17.0, and flowcharts, number lines, meters, grids and shapes 0.18.0.

Every example is rendered in CI (`packages/remark/test/examples.test.ts`) and must have no errors or warnings. The Playground's Examples picker lists them in the order below.

## Everyday calculators

| Example | What the reader changes |
|---|---|
| [Compound interest](compound-interest.md) | Deposit, rate and years; the formula is worked through with the reader's numbers |
| [Loan payment](loan-payment.md) | Amount, rate and term; monthly payment, a pie of loan against interest, the first payment's split and total interest over other terms in a bar chart |
| [Which phone plan is cheaper?](compare-plans.md) | Monthly data use and both plans' prices; both bills in a bar chart, the verdict, and a number line with the break-even point |
| [Split the bill](split-the-bill.md) | Bill, a tip radio with a custom amount shown only when chosen, and number of people; what rounding each share up adds to the tip |
| [Splitting a trip](splitting-trip.md) | Radio travel choices, a room-rate menu synchronized with a number box; lodging, total and per-person share |
| [Pancakes for any number of people](recipe-scaler.md) | Servings; the ingredient table rescales |
| [Running pace](running-pace.md) | Distance and time; pace, speed, times at the same pace over other distances in a table and a bar chart, and a Riegel marathon estimate |
| [What an appliance costs to run](electricity-cost.md) | An appliance select with a custom power box shown only when needed, hours a day and price per kWh; yearly costs compared in a bar chart |
| [Which monitor, which cable?](monitor.md) | Resolution, size, refresh rate and color depth; pixel density, a screen-shape rectangle, and data rate against DisplayPort links in a bar chart |

## Science and geometry

| Example | What the reader changes |
|---|---|
| [Dropping a stone](free-fall.md) | Height and a planet (or custom gravity): fall time, landing speed and fall times on four worlds in a bar chart |
| [Right triangle](right-triangle.md) | The two short sides: a to-scale drawing, hypotenuse, area, perimeter and both angles (`atan2`, `deg`) |
| [Powers and roots](powers-and-roots.md) | Zero and negative bases, radio opt-in, lazy formulas and retained hidden inputs |

## Practice and quizzes

| Example | What the reader changes |
|---|---|
| [Percentages: practice](percent-quiz.md) | A discount calculator, then four seeded questions (number, single and multiple choice) that change with each new variant |

## Engineering estimates

| Example | What the reader changes |
|---|---|
| [API throughput and rate limits](api-throughput.md) | Concurrency, latency, page size and the rate limit; when more concurrency stops helping, with a meter of the rate limit in use and the concurrency that reaches it |
| [Queue recovery](queue-recovery.md) | Incoming traffic, worker capacity and outage duration; recovery time with live equations |

## Charts and visuals

| Example | What the reader changes |
|---|---|
| [Portfolio pie](portfolio-pie.md) | Amounts of three holdings; pie charts show their shares, normalized automatically |
| [Budget bars](budget-bars.md) | Income and costs; bar charts on one scale, a negative balance and a fixed `max` |
| [Loan decision flow](loan-flow.md) | Credit score and income; a flowchart highlights the path the applicant takes |
| [Visuals](visuals.md) | A guess on a number line, a meter, tone, a rain grid, and a ladder triangle whose angle is toned, metered and checked against the one-in-four rule |

## Controls and syntax

| Example | What it shows |
|---|---|
| [Readable edit and slider controls](readable-controls.md) | Accessible names, inline and standalone controls, and the legacy `:input` spelling |
| [Delivery select](select-control.md) | A numeric select list synchronized with a number box |
| [Delivery radio](radio-control.md) | Radio options with named constants and `{{value}}` labels |
| [Portfolio split](portfolio-split.md) | A slider without its own number (`output=none`); the author formats the values, and a pie of the whole portfolio |
| [Generous container fences](generous-fences.md) | Conditions combined with `and`, and a callout inside a longer outer fence |
