# Strings and structured data in Calc

S1 is implemented in 0.36.0 (#593). [Try the bilingual plan example](../examples/plan-labels.md). S2 input data and finite choices are implemented in 0.36.0 (#596). Single-line edits and string choices are available in 0.36.0 (#598). Everything through "String controls" describes shipped behaviour. "Text from numbers" is implemented and not released yet. The sections "Later decisions" and "Related proposals in dependency order" remain proposals under [#551](https://github.com/vchernoy/active-md/issues/551).

## Which labels belong in the document?

A bilingual radio group can already store 1 and show “Basic” or “Базовый”. Keep that pattern for localized copy and purely numeric formulas. A ticker from a dataset or the name returned by a search belongs to the data. A string field keeps it attached to its row through filtering, reordering and selection. Start with the second use case, with no text editor required.

```text
plans = [{en: "Basic", ru: "Базовый", price: 10},
         {en: "Plus", ru: "Расширенный", price: 15}]
input russian = 0 in 0..1
fn cheaper(a, b) if a.price <= b.price then a else b
best = cheaper(plans[0], plans[1])
label = if russian then best.ru else best.en
```

Display `:value[label]` as plain text. Chart titles and labels take strings too (#605): `::slice[{{best.en}}]{value=best.price}`, or `::bar[{{row.en}}]{value=row.price}` for each row of `plans`; other bracket labels take constant strings, and flowchart node labels only numbers. Prices, conditions, chart axes, sorting keys, quiz scoring and arithmetic remain numeric. The example uses two rows to make tie behavior explicit. A longer nonempty table could reduce pairs with the same comparison.

## S1 — literals, selection and output

- Double quotes with JSON escapes, including paired surrogate escapes. Reject raw control characters, malformed escapes and unpaired surrogates at the source span. Keep the original spelling in diagnostics. Lex strings before interpreting comment markers or braces inside them. Existing spans keep their editor offsets.
- A string is an immutable scalar. Infer through names, arrays, records, branches, functions and equality. An identity function can serve numeric and string calls independently. `["VTI", 1]` diagnoses the second member. `if x then "VTI" else 0` diagnoses the conflicting branches. Reject numeric formats on strings, `"1" == 1`, `if "yes" then ...`, implicit interpolation, arithmetic and relational ordering. Empty text is a value.
- Equality compares the decoded sequence of Unicode scalar values. No locale, trimming, case folding or automatic normalization. `"\u0041" == "A"` succeeds. `"é" == "e\u0301"` is false. Normalize external identifiers explicitly with a versioned import policy if needed. Values that are equal after NFC normalization but stored differently stay distinct. Two such values in one string domain (`input t = "é" in ["\u00e9", "e\u0301"]`), or among the option values of one control, get a warning (#603); exact duplicates are an error.
- Host result `{kind: "string", value: string}` and string leaves in nested host results. Audit exhaustive switches and numeric sinks in all consumers before shipping. Narrow result types at each sink. Render through escaped text nodes in SSR and textContent on updates, including table cells. Never reinterpret as HTML, Markdown, math, a URL, an attribute name or Calc. Test literal markup, bidirectional labels, quotes, newlines and identical SSR and hydrated output. Use isolation for bidirectional display.
- Keep literals in Calc blocks initially. Reference names from directive attributes to avoid a second escape grammar. Preserve existing source size, depth and step limits. Check budgets before allocating or emitting results.

### String literals in directives (#595)

Markdown reads a directive before Calc does, so a literal written there can't hold every character.

- In a bracket label, `[` and `]` inside a literal must balance. `:value[if x then "a[b]" else "c"]` works. A lone `]` ends the label early and a lone `[` leaves it open. `:::when[r == "a]b"]` is then a paragraph, so its content is always shown. A `:::when` opener left as paragraph text and a cut `:value` label each get a positioned error.
- A quoted attribute value can't contain its own quote. Write `good='r == "a"'` or `good="r == &quot;a&quot;"`. `good="r == "a""` gets a positioned error. `]`, `{` and `}` are fine inside a quoted value.
- In `{{…}}`, a literal can't contain `{` or `}`.

When in doubt, define the text or the comparison in a calc block (`ok = r == "a]b"`) and write `:::when[ok]`. These errors are authoring hints. They do not enforce visibility.

### Limits and tests

Limits are 4 KiB of decoded UTF-8 per literal, 256 KiB of string data per materialized array or table result and 256 KiB of displayed Calc text per document. Source and literal limits bound decoding. Equality charges the UTF-16 lengths of both operands. Materializing arrays and cells charges UTF-8 bytes per appearance, including repeated references. The evaluation step limit can be reached before the byte limit.

The string budget counts decoded UTF-8. Direct text output normalizes carriage returns for HTML and replaces NUL with the replacement character. The evaluator preserves the original scalar sequence. Strings can occur inside row records. To show a flat string array, first project each item to a record. The table key remains numeric. String length, indexing, joining (since added, see “Text from numbers”) and input declarations are outside S1.

## S2 — constrained inputs and persistence

[Working example](../examples/ticker-choice.md). A domain can use named constants or an earlier constant array. A finite domain does not introduce a new nominal type. The field order of a record is irrelevant. Changing one field alone can produce a record outside the domain.

```calc
Black = {col: 0, name: "Black"}
Red = {col: 1, name: "Red"}
input color = Black in [Black, Red]
input funds = ["VOO", "SPY", "VOO"] in ["VOO", "SPY", "SPYM"]
input notes = [] in array[..10] of string[1..80]
```

The list after `in` must be unique. The initial `funds` array can hold the same ticker twice. For a record default containing arrays, write the arrays inline in the default. Use `apply`, session setters or validated host restoration to change these values. Existing text output stays plain. See [Build a watchlist](../examples/string-controls.md) for synchronized controls.

### String controls (#598)

Declare `input fund = "VOO" in ["VOO", "SPY"]` and offer `::option[Vanguard]{value=VOO}` in radio or select. The attribute spells the actual value even if a Calc constant has the same name. For `input funds = [] in ["VOO", "SPY"]`, use a checkbox group or a multiple select. These controls store distinct values sorted by UTF-16 code units. A plain array can still contain repeated tickers. The separate `:checkbox` toggle and `:::checkboxes` group of independent toggles use 0 and 1.

For single-line free text use `::edit[Name]{input=name}` with `input name = ""`. A length constraint is optional. A valid edit updates peers immediately. An invalid draft stays in the editor until corrected or reset. Avoid sharing documents with personal values included.

```text
input ticker = "VTI" in ["VTI", "BND"]
input portfolio = [] in array[..30] of {
    ticker: string[1..5], shares: 0.., tags: array[..3] of string[1..12]
}
```

A finite domain constrains membership, a length range only constrains size. The second declaration alone allows other tickers. To list them, put the domain inside the constraint, after 0.37.0 (#578): `ticker: ["VTI", "BND"]`, or `ticker: tickers` for a constant array defined above. Keep stable ticker values across languages and translate the option labels in the host. Verify domain uniqueness using decoded equality. Preserve leading zeros and whitespace. Use the same validation on initial values, edits, action patches, imports and restore.

Use Unicode scalar counts for `string[1]`, ranges and future `len`, indexing and slicing. “😀” has length 1, “é” with a combining accent has length 2 and “👩‍💻” has length 3. A user-visible grapheme can span several positions. Keep cursor movement and grapheme-aware truncation in the UI. Future indexing would return a one-scalar string. Prefer bounded copies for small slices to avoid retaining large backing strings. Budget scans, including repeated random indexing. Defer indexing until there is a measured need.

The Playground uses tagged strings within structured snapshots. Legacy numeric values remain separate. Only include values in a shared link when they are safe for recipients. Embedding apps manage their own persistence.

## Text from numbers (#551, unreleased)

`join("2022-", text(last, "plain"))` names a table row after a live year. `text(value, format)` turns a number into a string with a format of `:value`, written as a literal, and `join` puts 2 to 8 strings together. The result works wherever a string does: names, records, arrays, functions, branches, `==`, table cells, chart labels and `:value`.

Decided against:

- **`+` for strings.** `a + b` in a function settles both as numbers, and `"1" + 1` would need a rule.
- **Placeholders in a literal** (`"2022-{{last | plain}}"`). Such a literal is plain text today, and the braces already mean something when it stands inside a label.
- **A default format.** `text(last)` would print a year as `2,025`.

The text follows the page's locale, so a string built from a number can differ between readers. Compare and store the number. A string input whose default or domain uses `text` can refuse a value saved in another locale. See [the rules](DESIGN.md#text-from-numbers-551-unreleased).

Still out: length, slices, search, upper and lower case, and reading a number from text. Each needs a rule for Unicode.

## Later decisions

Keep currency formatting and translation in ActiveMD. Decide whether to permit control characters in identifiers. Benchmark long equal prefixes, nested equality, fan-out through arrays and mobile rendering before selecting final limits.

## Related proposals in dependency order

These are separate review decisions. None is required for S1.

1. **Option ([#547](https://github.com/vchernoy/active-md/issues/547)).** An empty search for a ticker should yield absence. Sketch `firstMatch(rows, ticker) ?? fallback`. Unify the fallback with the payload. Require context for a bare None, handle missing values exhaustively and keep empty text, zero and None distinct. A budget error must still fail the action. Decide whether nested options matter before adopting a nullable wire representation.
2. **Array operations ([#581](https://github.com/vchernoy/active-md/issues/581)) and reusable helpers.** Keep the executable [library example](../examples/calc-standard-library.md) as the baseline. Compare `append(rows, row)`, `concat(a, b)` and `a + [row]` on empty typed arrays, nested arrays and conflicting record shapes. Require identical element types, add length bounds, charge construction and preserve repetitions. Prefer named helpers while measuring usage. The build-time import idea shipped in 0.37.0 as local Calc modules (`module`, `import`, `export`; DESIGN.md, "Local Calc modules") and the `prepareModules` host adapter ([CALC-REGISTRY.md](CALC-REGISTRY.md)): duplicate names are rejected, imports name only earlier modules, expanded code counts toward source limits and is embedded in shared documents, and nothing is fetched at run time.
3. **Editable tables ([#567](https://github.com/vchernoy/active-md/issues/567)).** Start with fixed columns and existing rows. A ticker edit proposes a replacement for the selected source row. Look up the price, preserve quantity and reject duplicate tickers for a positions table. Permit duplicates for purchase lots. Use stable source identity across display sorting, reject a stale edit after deletion, and commit the complete array once. Later enable add/delete within declared bounds. Keep computed columns read-only. Numeric IDs with localized labels already model a closed fund list. The 0.37.0 [lot editor](../examples/lot-editor.md) ([CALC-LOT-EDITOR.md](CALC-LOT-EDITOR.md)) is the current pattern for row identity with existing controls: stable IDs, replace in source order, add and remove.
4. **Offline data ([#587](https://github.com/vchernoy/active-md/issues/587)).** A host can preview a CSV with ticker and shares or JSON records. Explicitly map columns, validate encodings, headers, finite numbers, source size, depth, row limits and complete shape. Keep `001` a string. Show row and field diagnostics. Replace once on confirmation and preserve the prior snapshot on failure. Keep local data out of shared links by default. No file access from Calc.
5. **Variants ([#548](https://github.com/vchernoy/active-md/issues/548)).** Compare named `Trade = Buy(Lot) | Sell(Lot)` with structural tags inferred from constructors. Named sums give a closed set and predictable exhaustiveness checks. Structural tags reduce declarations but require rules for widening, unknown tags and ambiguity. Require exhaustive handling before projecting a payload. Bound recursive value depth separately from function calls.
6. **Functions and recursion ([#315](https://github.com/vchernoy/active-md/issues/315)).** Existing `sortBy="cost(row)"` binds a row locally. A future first-class `map(rows, cost)` needs inferred argument and result types, capture rules and a decision on function equality. Start with functions excluded from equality, snapshots and input values. For direct and indirect recursion share the caller's step budget, cap stack and allocation, and use a controlled evaluator stack. Consider explicit signatures for mutually recursive groups. Defer memoization until keys include all captured input dependencies and cache memory is bounded.
