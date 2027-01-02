# Calc arrays, lambdas and types: research note

Status: **research**, except three parts that are **implemented**: phase 1 (arrays of numbers,
0.23.0, #376), phase 2a (indexing, arrays in functions, a host result, 0.26.0, #406) and
membership `e in xs` (0.27.0, #423); see those sections below. Arrays of records and of arrays,
records holding arrays and array `==` came later with [CALC-NESTED.md](CALC-NESTED.md)
(0.28.0–0.31.0), and `fold`/`scan` with [CALC-LOOPS.md](CALC-LOOPS.md). The rest of the note looks at how arrays
(#108) and lambdas can be type-checked without annotations, when an array holds values of
different types and a function or lambda is applied to each element. It builds on records
([CALC-RECORDS.md](CALC-RECORDS.md), #216), functions ([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md))
and the recursion note ([CALC-RECURSION.md](CALC-RECURSION.md), #295), which proposes `scan`.
The open choices are listed as questions 1–8, each with a recommendation.

**Proposed first slice** ([#216 follow-up](https://github.com/vchernoy/active-md/issues/216#issuecomment-7609225131)): arrays whose elements all have one type,
of any supported type, before any of the mixed-type model below. See "A first slice" near the
end. The union model stays the research direction for later; it is not rejected.

**Superseded: lambdas (#451, #490).** Calc has no functions as values: no lambdas, and no functions
passed, stored or returned. Map and filter are `for`, and accumulation is `fold … for` and
`scan … for` ([CALC-LOOPS.md](CALC-LOOPS.md)). Where this note applies `map`, `reduce`, `scan` or a
lambda to elements, read it as the type question it asks: the same element-by-element checking
applies to a `for`, `fold` or `scan` body.

Baseline: ActiveMD after records phase 1 (#298). Calc values are numbers, and records exist
only inside the parser.

## The problem

Static analysis can't always know one exact type for a value:

```calc
fn mul3(x) { x * 3 }

a = mul3(10)
b = mul3([1, 2, 3])
c = mul3("abc")

arr = [10, "abc", [1, 2, 3]]
arr3 = map(arr, mul3)
```

`mul3` works for any argument that supports `* 3`. Whether this program is valid depends on
the operator table, which questions 1 and 2 leave open:

- **If text supports `* number`** (repetition, the alternative in question 2), every element of
  `arr` supports what `mul3` needs. The program can never fail, yet a type system that demands
  one element type per array, or one parameter type per function, would reject it.
- **Under this note's recommendations** (question 1 element-wise, question 2 an error), `c` and
  `arr3` are author-time errors that name the member: "`mul3` needs `x * 3`; text doesn't
  support `* number`". The same program without the text,

  ```calc
  arr = [10, [1, 2, 3]]          // elements: number | number[]
  arr3 = map(arr, mul3)          // [30, [3, 6, 9]]
  ```

  is valid, and is still rejected by a one-type-per-array rule.

The examples below use the full table (text with `* number`) only to show how the checks work;
each says where the recommendations would reject it.

## The model: sets of types, checked per operation

Analysis works with **the set of types a value can have** (a union), not one type.

- **An array's element type** is the union of its elements' types: `arr` has elements
  `number | text | number[]`.
- **A function's body gives constraints** on its parameters (CALC-RECORDS R5): `mul3` needs
  "x supports `* number`". The constraints are a closed, built-in set: arithmetic operators with
  their result types, `==` and hashing, ordering, and "has field `f`".
- **A call is checked for every member of the argument's union.** `map(arr, mul3)` checks `mul3`
  with `number`, `text` and `number[]` in turn; each must meet the constraints. With text
  repetition the result is the union of the results, and `arr3` has elements
  `number | text | number[]`. Under question 2's recommendation the `text` check fails, so the
  call is an error naming text.
- **At run time, each value carries its type,** and the operation is chosen by the actual
  value: `10 * 3` multiplies, `"abc" * 3` does what question 2 decides, and `[1, 2, 3] * 3` does
  what question 1 decides.
- **An operation that doesn't fit every member is an error at author time,** naming the member.
  With the full table, where `arr3` can hold text:

  ```
  d = map(arr3, (x) => x + 1)
  → error: elements of arr3 can be text; text doesn't support "+ number"
  ```

This checks statically that "no such operation" can never happen at run time, while the choice
of operation stays dynamic. It is constraint classes (as in Haskell) over union types (as in
TypeScript), with no annotations.

### Records inside unions

The same rule covers records. With `[{ age: 25 }, { age: 30, income: 5 }]`, the element type is
`{ age } | { age, income }`. `x.age` is allowed, since every member has it. `x.income` is an
error naming the member without it.

A lambda can also put a union inside a record:

```calc
age = [13, "25"]                                   // elements: number | text
people = map(age, (a) => { age: a, name: "…" })
```

Checking the lambda for each member gives `{ age: number, name: text }` for a number and
`{ age: text, name: text }` for a text. The element type of `people` can be written two ways:

| Form | What the analysis keeps |
| --- | --- |
| **A union of records:** `{ age: number, name } \| { age: text, name }` | Exact: the fields of one element go together. If `name` depended on `a`, the link would be kept |
| **A record of unions:** `{ age: number \| text, name }` | Simpler, but the link between fields is lost |

Specialising the lambda per member produces the first form naturally (question 5). Either way:

- `x.name` is allowed;
- `x.age * 2` is allowed if text supports `* number`; under question 2's recommendation it is an error naming text;
- `x.age + 1` and `:value[people.age]` are errors: "age can be text".

### No implicit conversion

`"25"` is text, not a number. `"25" + 1` is an error, not `26` or `"251"` as in JavaScript.
Turning text into a number takes an explicit function (question 6).

Comparison follows question 7:

- `13 == "13"`, with literal operands, is a **type error**: `number` and `text` can never be equal,
  just as `number` and a record can't.
- `x == 13`, where `x` is `number | text`, is allowed, since `x` can be a number. When `x` holds
  text at run time, the result is `false`, with no conversion.

## Lambdas stay second-class

> **Update (#451):** accumulation is now proposed as syntax, without functions as values:
> `fold acc = 0 for x in xs do acc + x` and `scan acc = 0 for x in xs do acc + x`, alongside `for`,
> which already covers map and filter. See [CALC-LOOPS.md](CALC-LOOPS.md). The lambda-based
> built-ins below stay a research direction only if higher-order functions are wanted later.

Applying a function to each element is only checkable if the analysis knows which function is
applied. So:

- A lambda `(a, b) => expr`, or the name of an `fn`, can only be **passed as an argument**. In the
  first slice, only to the built-ins `map`, `filter`, `reduce` and `scan`, as DESIGN §4.8 says.
  Passing one on to a user function, as in the `apply` example below, is a later step that needs
  its own decision.
- It can't be **stored** in a name, a record or an array, **returned**, or **chosen** by `if`.
  DESIGN §4.8 already says "They can't be stored in a name".
- So every call site sees a concrete function. With no recursion, checking a call by
  specialising the body for its actual argument types, and for each member of a union, always
  ends. The existing cap on specialisations (`MAX_SPECIALISATIONS`) bounds the work.
- Errors point at the call and name the requirement:

  ```
  apply(people, (x) => x.income * 2)
  → error: the lambda reads x.income; elements of people have only age, name
  ```

- Every data value can be hashed (CALC-RECORDS R7). Lambdas are not data, so they don't need to be.

If lambdas ever became first-class values (stored, returned, chosen at run time), this would
need a much larger type system or run-time checks, and errors would move from the author to
the reader. That is not proposed.

## What stays dynamic

Types don't depend on values, but some outcomes do. These are error values, like division by
zero today:

- an index out of range, or `first` of an empty array;
- an array whose length comes from an input (`range(1, n)`) and passes the length limit;
- `number("abc")` (question 6).

## Implementation consequences

- **Values carry a type tag at run time.** Records phase 1 resolves records away while parsing,
  so the evaluator sees only numbers. That can't work for arrays of variable length or for
  choosing an operation per element. Real record values at run time (CALC-RECORDS phase 5) come
  before arrays.
- **Numeric sites** (`:value`, `when`, attributes, charts) still need a number. A union such as
  `number | text` there is an error, unless the program narrows it (question 3).
- **Limits:**
  - a maximum array length (10,000 is proposed for lists in DESIGN §4.8);
  - a maximum number of members in a union, for example 16, so that a union can't grow without
    bound through nested `map`s;
  - the existing specialisation and step budgets.
- **Each built-in operation needs a result type for each operand type,** for example
  `number * number → number` and `text * number → text`.

## Alternatives considered

| | Rule | Verdict |
| --- | --- | --- |
| A | **Homogeneous arrays:** every element has the same type | Simple, but rejects `map([10, [1, 2, 3]], mul3)`, which can't fail under the recommended operator table. Proposed as the first slice (see below) |
| B | **Common fields only:** an array of records gets the fields all elements share | Statically safe, but a missing field silently drops it from the type. Subsumed by the model above, which reports it at the access |
| C | **Unions with an operation that must fit every member** (the model above) | Recommended as the longer-term model, after the first slice |
| D | **Run-time checks only:** an unsupported operation is an error value | The reader finds the error, at some slider value, instead of the author. Against the project's aim |

## Open questions

1. **`[1, 2, 3] * 3`:** element-wise (`[3, 6, 9]`, as in NumPy and Excel) or repetition
   (`[1, 2, 3, 1, 2, 3]`, as in Python)? Recommended: element-wise, which is what a calculator
   reader expects.
2. **`"abc" * 3`:** repetition (`"abcabcabc"`) or an error? Text in Calc is mostly for labels and
   choices. Recommended: an error until a real document needs it, so that `mul3("abc")` is
   rejected.
3. **Narrowing:** should `if(isText(x), …, …)` narrow `x`'s type inside each branch, so that a
   union can reach a numeric site? Recommended: yes, as a small fixed set of tests
   (`isNumber`, `isText`, `isList`, `has(x, field)`), not general flow typing.
4. **Result types of built-in operations** depend on operand types, and must be written down for
   each operation. Recommended: a table in DESIGN §4.9, checked by tests.
5. **A union of records or a record of unions?** Recommended: keep the union of records, which is
   exact, and show it to authors as a record of unions when no field depends on another.
6. **Text to number:** an explicit `number(x)`? It gives an error value for text that isn't a
   number. Recommended: yes, with the same number syntax as Calc literals and edit boxes.
7. **`==` across types:** allowed when the two operands' type sets overlap. `x == 13` with
   `x: number | text` is `false` whenever `x` holds text. It is a type error when they can't
   overlap, as in CALC-RECORDS R7: `13 == "13"` (number against text) and a number against a
   record. Recommended as stated.
8. *(Superseded by CALC-LOOPS, #451: these are syntax, not built-ins with a function argument.)*
   **Argument order of `map`, `filter`, `reduce` and `scan`:** the array first, then the function,
   as in Excel's `MAP(array, lambda)`. It reads left to right and chains well. DESIGN §4.8's
   `scan(months, 0, (b, m) => …)` already has this order. Recommended. The lambda arrow stays `=>`,
   as in DESIGN §4.8.

## Phase 1: arrays of numbers

Implemented in 0.23.0 (#376). It is the part of the first slice below that the open questions
in #108 (indexing base, patterns, data sources, sorting without lambdas) don't affect.

```calc
input rate = 5 in 0..20
prices = [12, 30, 7.5]
total = sum(prices)                         // 49.5
avg = mean(prices)                          // 16.5
months = range(1, 12)                       // [1, 2, …, 12], inclusive
growth = for m in months do 1000 * (1 + rate / 100) ^ (m / 12)
big = for p in prices if p > 10 then p * 2  // [24, 60]
count = len(big)                            // 2
top = max(prices)                           // 30; min and max also take one array
paid = sum(for m in range(1, 12) do 100)    // 1200
```

- **Values:** arrays of numbers. Length is not part of the type and can depend on an input
  (`range(1, n)`), up to 10,000 elements (`MAX_ARRAY_LENGTH`).
- **Literal** `[a, b, c]`: a trailing comma allowed. `[]` is the empty array (#388, after 0.23.0),
  which fits wherever any array does, such as `if n > 0 then range(1, n) else []`; a name whose
  value is only ever `[]` gets a warning, since nothing can be added to it. Newlines inside `[ ]`
  are spaces, as inside `( )`.
- **`range(a, b)`:** whole numbers from `a` to `b` inclusive, empty when `b < a`. Ends that are
  not whole numbers, or a range longer than the limit, are errors.
- **`for x in A do E`** maps. The body extends to the end of the expression, like `else`, and `x`
  is visible only in it. With the newline rule (#361), `in`, `if`, `then`, `do` and `{` can start
  the next line. This is the `for` of #108's comment on iteration without lambdas. It is calc's
  map and filter; there are no lambda-based `map` and `filter` (CALC-LOOPS, #451).
- **Bodies and filters (#396, 0.25.0):**

  ```
  ForE -> for name in E do Body
        | for name in E Body        -- Body starts with "{", "if" or "for"; for "{",
                                    --  the source doesn't end in "}"
  Body -> E | if E then E | if E then E else Body | { S… Body }
  ```

  An `if` always has `else`, except as the result of a `for` body: there, a missing `else` leaves
  the element out. That covers the body itself, a block's result and the end of an `else if`
  chain; anywhere else (an operand, an argument, a local, a `then` branch) it is a positioned
  error. `do` may be left out before `{`, `if` or `for`, since none of them can continue an
  expression; `} {` is never adjacent, so a source ending in `}` needs `do`. Examples:
  `for p in prices if p > 10 then p`, `for x in xs { t = x * 1.2; if t > 15 then t }`, and
  `for x in temps if x > 30 then x else if x < -10 then -x`. The 0.23.0 filter
  `for x in A if C do E` still works, with a warning that suggests `then`; `else` after it is an
  error.
- **Aggregates:** `sum`, `len`, `mean`, and `min`/`max` with a single array argument. `sum([])`
  and `len([])` are 0; `mean`, `min` and `max` of an empty array are error values.
- **Quantifiers (#699, 0.39.0):** `all(xs)` and `any(xs)` take an array of numbers and give 1 or 0, with "not 0"
  as true, as in a condition. `all([])` is 1 and `any([])` is 0. They read an array that is already built, so there is
  no short circuit: an error or a missing element anywhere in it is an error.
- **Missing elements (#547, 0.38.0):** an element can be `none`, a missing number. `len` counts it, `for` and `xs[i]`
  read it, and `sum`, `mean`, `all`, `any`, `min`, `max`, `==` and `in` of an array that can hold one are errors at the array. Leave the missing
  ones out first: `mean(for x in xs if not isNone(x) then x)`. The mean, minimum and maximum of an empty array stay errors,
  never `none`; write `if len(xs) == 0 then none else mean(xs)` to choose it. A host reads a missing element as `null`.
  See DESIGN §4.3, "Missing numbers".
- **Names:** `sum`, `len`, `mean`, `all`, `any` and `range` are not reserved: they stay usable as names for
  values, and only a call means the built-in. A user function with one of these names replaces
  it. `for` and `do` were reserved in #367.
- **Where arrays can be:** document definitions, block locals, `if` branches (all branches
  arrays), the arguments above, and the source of a `for`. Where a number is needed (arithmetic,
  `:value`, `{{…}}`, `when`, attributes, record fields) an array is a positioned error that
  suggests `sum(…)`, `len(…)` and so on.
- **Evaluation:** strict. An array's elements are computed when the array is, and an error in any
  element is the array's error. Steps are charged per element, and the static cost estimate
  counts a computed array at the length limit. A named array means what it meant at its
  definition: its names are document names even where a reader has a local of the same name, its
  calls use the functions defined above it. Successful named-array references are memoized by name
  within one evaluation pass, including repeated indexing inside loops/functions and scalar readers
  sharing that pass. `evaluate()` and a session's `set`/`reset` recomputation share a pass across the
  affected scalar definitions. Across settled read evaluations (`session.get`, compiled expressions,
  and generated row sequences), a session also keeps plain (record-free) computed document arrays up
  to 50,000 elements until the next accepted input change, charging each reader the recorded step,
  page, and nesting costs so limits and errors match uncached evaluation regardless of cell order
  (#481). It records what each array, and each record fold that arrays read, takes by itself and what
  it reads, and charges a reader only for what it has not paid for yet. An array as written and the
  simplified one have one value, but costs of their own if simplifying changed something in it: each
  is evaluated once (#925). A fold's state is not kept: the fold may run again for another of its
  arrays, and a reader that has paid for it is not charged twice. Inside `batch()`, the store is
  cleared on change and disabled until settled; each string counts as one element. Arrays containing
  lazy records are not cached across evaluations, and generated arrays are still computed strictly in
  full, without a lazy prefix. An error in an array is an error in every reader ("depends on an error
  in xs").
- **Hosts:** `names` lists an array name with kind `'array'` and `Program.arrays` holds its
  expression. Since phase 2a, `session.get` returns its elements (below). Since #413 a computed array
  is in a session's change set when its value changed (or, if no host has read it, when a name it
  reads changed); see DESIGN §5.
- **Array inputs (#86, 0.26.0):** `input extras = [10] in 0..100` declares an input whose value is
  an array of numbers. In 0.26.0 the value was canonical (sorted, distinct, `-0` as `0`); since
  0.35.0 (#579) an array input keeps its order and repetitions (`input extras = [20, 10, 10] in 0..100`
  gives `extras[0]` = 20 and `len(extras)` = 3). Only an input bound to a checkbox group or a
  multiple select stores its selection sorted and distinct. It is read like any document array;
  hosts set it with `session.set` and read it with `session.allInputValues()`. See DESIGN §4.8,
  "Array inputs".

## Phase 2a: indexing, arrays in functions, a host result

Implemented in 0.26.0 (#406). Elements are still numbers.

```calc
fn big(xs, limit) for x in xs if x > limit then x
prices = [12, 30, 7.5]
input k = 1 in 0..2
pick = prices[k]                       // 30
last = prices[len(prices) - 1]         // 7.5
top = big(prices, 10)                  // a document array: [12, 30]
total = sum(top)                       // 42
```

- **Indexing from 0** (decided on #108): `xs[i]` is an element of any array: a name, a literal,
  `range(…)`, `(for …)` or a call. The index is any numeric expression. One that is not a whole
  number from 0 to `len(xs) - 1` is an error value at the index ("index 3 is outside the array:
  it has 3 elements, indexes 0 to 2"; "an index must be a whole number, got 1.5"). Indexing a
  number or a record is an author-time error. Like `.field`, `[` reads an element only on the
  same line; on the next line it starts an array literal, so a block's result can still be one.
- **Arrays in functions:** parameters, results and bodies can be arrays: literals, `for`,
  `range`, the aggregates, indexing, `[]`, and document arrays, which a body reads in document
  scope. Inference adds an array type to the record and number types: a parameter used as an
  array (`sum(xs)`, `for x in xs`, `xs[i]`) needs an array argument, and a call whose result is
  an array is an array where it is called, so it can name a document array. (In 0.26.0 a record could not hold
  an array and `==` on arrays was an error; both work since 0.31.0, see
  [CALC-NESTED.md](CALC-NESTED.md): `fn rec(x) { a: x }` called with `[1, 2]` gives a record whose
  `a` is an array, and `[1, 2] == [1, 2]` is 1.)
- **Host result:** `session.get('xs')` returns `{ kind: 'array', items }`, frozen, evaluated
  when asked for with the session's limits, or an error result (a broken array, one too long).

## Membership: `e in xs`

Implemented in 0.27.0 (#423).

```calc
input extras = [10] in 0..100
insured = 10 in extras                 // 1 when 10 is checked
both = 10 in extras and 20 in extras   // no parentheses needed
plain = 20 not in extras               // not (20 in extras)
```

- **Defined by `==`.** `e in xs` is 1 when some element `x` has `x == e`, otherwise 0, and `e in []`
  is 0. Evaluation shares `==`'s comparison: numbers as `==` compares them (`-0 in [0]` is 1), records
  structurally. The left side is evaluated first, then the array; each element compared costs a step,
  and the first match ends the comparisons. The whole array is built first, so an error in the left
  side or anywhere in the array is the result even when an earlier element matches
  (`1 in [1, [1, 2][5]]` is the index error).
- **Typing shares `==`'s check** (decision 7, CALC-RECORDS R7), with the element type as the other
  side. The right side must be an array; anything else is an error at it. An already-diagnosed invalid
  right operand keeps its original positioned error without an additional membership type error (#425).
  In function bodies, membership checks the inferred type after the whole body, so a parameter used
  as a record is diagnosed at membership even when its field access appears later (#425).
  A left side whose type can
  never equal the element type is an error at the `in`, never a silent 0, such as a record or an array
  against an array of numbers. For arrays of records, of arrays and of strings, `in` follows the
  element type with no new rule: a number against an array of records, or records of different shapes, are errors
  for the same reason they are for `==`. A function parameter compared with `in` takes the element type.
- **Precedence** is `==`'s, and like the other comparisons `in` is non-associative. After
  `input x = …` a top-level `in` still starts the range; after `for`, `in` still follows the name.
  Between `if` and `then` in an input default it is membership, so
  `input b = if 2 in [1, 2] then 1 else 0 in 0..1` needs no extra parentheses (#425).

**Not yet** (open in #108): array patterns, display of a whole array, sorting, `a..b` ranges,
and data sources. Arrays of records (0.28.0), records holding arrays and arrays of arrays
(CALC-NESTED milestones 4b and 4c) exist, with `==` on arrays. Accumulation exists as `fold … for`
and `scan … for` with a number state (0.27.0, CALC-LOOPS), a record state (0.29.0, #482), arrays
of records or of arrays as the source (CALC-NESTED milestones 4a, 4c), and an array state (4c).

Outside parentheses, keep `not in` on one line. Splitting its words reports one positioned error
and preserves following statements (#425).

## A first slice

The nested-data proposal is developed in [CALC-NESTED.md](CALC-NESTED.md) (#492), with
implementation phases and open questions for review. Arrays of records (0.28.0), record state
for `fold`/`scan` (0.29.0) and `fold`/`scan` over arrays of records (milestone 4a) are
implemented, and so are records holding arrays (milestone 4b) and arrays of arrays (milestone 4c).

Proposed in [the #216 follow-up](https://github.com/vchernoy/active-md/issues/216#issuecomment-7609225131), as a smaller start than the union model:

- **Homogeneous arrays of any supported type.** Arrays of numbers, of records and of arrays all
  compose, and records can hold arrays. Every element has one type, for records the same exact
  shape. Two records that are both valid arguments to one field-constrained function can still
  differ too much to share an array.
- **Length is not part of the type,** and can depend on an input (`range(1, n)`), within the
  length limit.
- **Iteration stays syntax** (CALC-LOOPS, #451), with no functions as values:
  - `for x in xs do e` makes an array whose element type is `e`'s: numbers, records of one shape,
    or arrays. It needs no mixed arrays and no operator overloading.
  - `fold s = init for x in xs do step` gives one value of `init`'s type. With a record state
    (#482), several values can be carried at once (`{ bal, broke }`).
  - `scan s = init for x in xs do step` gives an array of states of `init`'s type. With a record
    state, that is an array of records, which can drive a table, for example one row per year.
- **Elements are read by index and field:** `rows[i].bal`, and `for r in rows do r.bal` for one
  column.

This slice needs internal record values at run time, which may arrive with CALC-RECORDS phase 2
(see its representation decision). It does not need the public host result for records
(phase 5, R8). The union model above, and questions 1, 2, 3, 5 and 7, matter only once mixed
arrays are allowed.

## Prior art

These are from general knowledge, not checked against current versions.

- **TypeScript:** infers union element types for mixed arrays (`(number | string)[]`) and requires
  narrowing (`typeof x === "string"`) before a member-specific operation.
- **Haskell:** type classes give constraints such as `Num a =>`, but a list holds one type;
  mixed lists need existential types or a sum type.
- **Python:** a list can hold anything; `x * 3` is dispatched at run time, and a wrong type fails
  only when reached.
- **Excel:** `MAP`, `REDUCE`, `SCAN` and `LAMBDA` take the array first; values are dynamically
  typed, and errors are values (`#VALUE!`).

## Relation to other work

- **Records (#216):** union members can be records, and "has field" is one of the constraints.
  Records phases 2–5 come before arrays.
- **Recursion (#295):** `scan` is the recommended way to build schedules. It is syntax
  (`scan s = init for x in xs do step`, CALC-LOOPS), and its state can become a record (#482). The
  type rules here apply to its step expression.
- **Arrays (#108):** this note covers the type rules that #108 leaves open ("typed values"); the
  syntax, built-ins and limits are #108's.

A rejected array-input declaration whose default is known to be an array retains kind
`array` in `Program.names`, with index `-1`. It remains broken, is absent from
`Program.arrayInputs`, and its readers report the dependency error.
