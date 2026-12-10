# Calc arrays, lambdas and types: research note

Status: **research, no decisions yet.** Nothing here is implemented. It looks at how arrays
(#108) and lambdas can be type-checked without annotations, when an array holds values of
different types and a function or lambda is applied to each element. It builds on records
([CALC-RECORDS.md](CALC-RECORDS.md), #216), functions ([CALC-FUNCTIONS.md](CALC-FUNCTIONS.md))
and the recursion note ([CALC-RECURSION.md](CALC-RECURSION.md), #295), which proposes `scan`.
The open choices are listed as questions 1–8, each with a recommendation.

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

`mul3` works for any argument that supports `* 3`. `arr` holds a number, a text and an array.
None of these is wrong: every element supports the operation `mul3` needs. A type system that
demands one element type per array (or a single parameter type per function) would reject a
program that can never fail.

## The model: sets of types, checked per operation

Analysis works with **the set of types a value can have** (a union), not one type.

- **An array's element type** is the union of its elements' types: `arr` has elements
  `number | text | number[]`.
- **A function's body gives constraints** on its parameters (CALC-RECORDS R5): `mul3` needs
  "x supports `* number`". The constraints are a closed, built-in set: arithmetic operators with
  their result types, `==` and hashing, ordering, and "has field `f`".
- **A call is checked for every member of the argument's union.** `map(arr, mul3)` checks `mul3`
  with `number`, `text` and `number[]` in turn; each must meet the constraints. The result is the
  union of the results: `arr3` has elements `number | text | number[]`.
- **At run time, each value carries its type,** and the operation is chosen by the actual
  value: `10 * 3` multiplies, `"abc" * 3` does what question 2 decides, and `[1, 2, 3] * 3` does
  what question 1 decides.
- **An operation that doesn't fit every member is an error at author time,** naming the member:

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
- `x.age * 2` is allowed if text supports `* number` (question 2);
- `x.age + 1` and `:value[people.age]` are errors: "age can be text".

### No implicit conversion

`"25"` is text, not a number. `"25" + 1` is an error, not `26` or `"251"` as in JavaScript.
Turning text into a number takes an explicit function (question 6). `13 == "13"` is `false`;
see question 7.

## Lambdas stay second-class

Applying a function to each element is only checkable if the analysis knows which function is
applied. So:

- A lambda `(a, b) => expr`, or the name of an `fn`, can only be **passed as an argument**: to the
  built-ins `map`, `filter`, `reduce` and `scan`, or to a user function.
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
| A | **Homogeneous arrays:** every element has the same type | Simple, but rejects `[10, "abc"]` with `mul3`, which can't fail |
| B | **Common fields only:** an array of records gets the fields all elements share | Statically safe, but a missing field silently drops it from the type. Subsumed by the model above, which reports it at the access |
| C | **Unions with an operation that must fit every member** (the model above) | Recommended |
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
7. **`==` across types:** `13 == "13"` is `false` when the two types can overlap (`number | text`
   against `number`); comparing types that can never be equal (`number` against a record) is a
   type error, as in CALC-RECORDS R7. Recommended as stated.
8. **Argument order of `map`, `filter`, `reduce` and `scan`:** the array first, then the function,
   as in Excel's `MAP(array, lambda)`. It reads left to right and chains well. DESIGN §4.8's
   `scan(months, 0, (b, m) => …)` already has this order. Recommended. The lambda arrow stays `=>`,
   as in DESIGN §4.8.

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
- **Recursion (#295):** `scan` with lists is the recommended way to build schedules. Its state can
  be a record. This note gives the types for `scan`'s lambda.
- **Arrays (#108):** this note covers the type rules that #108 leaves open ("typed values"); the
  syntax, built-ins and limits are #108's.
