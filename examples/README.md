# Examples

Real documents that show what active-md is for. Each one is plain Markdown: open it in the [playground](https://vchernoy.xyz/active-md/) or in a compatible host such as TypeBridge (Documents → Format → Markdown) and change the numbers. All examples use current readable edit/slider syntax and require ActiveMD 0.6.0 or later; the pie example needs 0.16.0, bars 0.17.0, and the flow and visuals examples 0.18.0. The readable-controls example also includes an explicitly marked legacy compatibility comparison.

| Example | What the reader changes |
|---|---|
| [Which phone plan is cheaper?](compare-plans.md) | Monthly data use and both plans' prices; both bills and the verdict update |
| [Compound interest](compound-interest.md) | Deposit, rate and years; the formula is worked through with the reader's numbers |
| [Loan payment](loan-payment.md) | Amount, rate and term; monthly payment, total cost and interest |
| [Pancakes for any number of people](recipe-scaler.md) | Servings; the ingredient table rescales |
| [Splitting a trip](splitting-trip.md) | Radio travel choices, a room-rate menu synchronized with a grouped number box, `{{value}}` option labels; lodging, total and per-person share |
| [Split the bill](split-the-bill.md) | Bill, tip and number of people |
| [Running pace](running-pace.md) | Distance and time; pace, speed and a marathon estimate |
| [Dropping a stone](free-fall.md) | Height and gravity: fall time and landing speed |
| [What an appliance costs to run](electricity-cost.md) | Power, hours a day and price per kWh |
| [Powers and roots](powers-and-roots.md) | Zero and negative bases, radio opt-in, lazy formulas and retained hidden inputs |
| [Generous container fences](generous-fences.md) | Combined conditions and a callout inside a generous outer fence |
| [Portfolio split](portfolio-split.md) | US and international shares from one slider without a built-in number; the author formats the values |
| [Portfolio pie](portfolio-pie.md) | Amounts of three holdings; pie charts show their shares, normalized automatically |
| [Budget bars](budget-bars.md) | Income and costs; bar charts on one scale, a negative balance and a fixed `max` |
| [Loan decision flow](loan-flow.md) | Credit score and income; a flowchart highlights the path the applicant takes |
| [Visuals](visuals.md) | A guess on a number line, a meter, tone, a rain grid and a ladder triangle |
| [Which monitor, which cable?](monitor.md) | Resolution, size, refresh rate and color depth; pixel density, screen size, a screen-shape rectangle, and data rate against DisplayPort links in a bar chart |
| [Right triangle](right-triangle.md) | The two short sides: hypotenuse, area and perimeter |

Every example is rendered in CI (`packages/remark/test/examples.test.ts`) and must have no errors or warnings.

- [Readable edit and slider controls (0.6.0)](readable-controls.md): accessible-only names, inline/standalone controls and legacy compatibility.
- [Delivery select (0.6.0)](select-control.md): numeric choices and synchronized controls.
- [Delivery radio (0.6.0)](radio-control.md): native numeric choices with a calc-owned default.

- [API throughput and rate limits](api-throughput.md): concurrency, request latency, page size and the rate-limit plateau. [Try it live](https://vchernoy.xyz/active-md/?example=api-rate-limit).

- [Queue recovery](queue-recovery.md): incoming traffic, worker capacity and outage duration, with live equations and recovery/flat/growing explanations. [Try it live](https://vchernoy.xyz/active-md/?example=queue-recovery).
