# @vchernoy/activemd

The `activemd` command checks [ActiveMD](https://github.com/vchernoy/active-md#readme) documents: Markdown pages with live calculations. It renders
each document with its default values, without a browser, and prints the errors and warnings with their line and column.

It needs Node.js 18 or later and no installation (before Node 22.12, npm warns about a dependency; the command works):

```sh
npx @vchernoy/activemd check loan.md
```

To have `activemd` at hand, install it with `npm install --global @vchernoy/activemd`, or add it to a project with
`npm install --save-dev @vchernoy/activemd` and pin the version.

## Usage

```text
activemd check [--json] [--strict] <file.md|-> ...
```

```sh
activemd check loan.md                 # one document
activemd check docs/*.md --strict      # several, and warnings fail too
some-generator | activemd check -      # standard input
```

A document without problems prints `OK`. Otherwise there is one line per message:

```text
8: 21: error: unknown name "totl"; did you mean "total"?
```

With several documents, every line starts with the file it is about: `loan.md: 8: 21: error: …`, `rent.md: OK`.

| Option | Meaning |
|---|---|
| `--json` | Print the result as JSON |
| `--strict` | Exit with 1 on warnings too, for CI |
| `--help`, `--version` | Print the help or the version |

| Exit code | Meaning |
|---|---|
| 0 | No errors. Warnings alone pass, unless you use `--strict`. |
| 1 | A document has errors |
| 2 | Wrong usage, or a document that cannot be read or is larger than 1 MiB |

A document close to 1 MiB can need more than 2 GB of memory. If Node runs out, it stops with an exit code of its own and
no result for any of the files.

With several documents, all of them are checked and the exit code is the highest one.

## JSON

- One document: `{"messages":[…]}`. A message has `severity` (`error` or `warning`), `message` and, when known, `line` and `column`.
- Several documents: an array with one object per file, in the order you gave them:
  `[{"file":"loan.md","messages":[…]},{"file":"gone.md","error":"Cannot read Markdown input."}]`.
- Exit code 2 gives `{"error":"…"}`: for the whole call when the usage is wrong, or for the one document.

## What it checks

The check covers the default render, with the `en-US` locale and quiz checks on, as in the
[Playground](https://activemd.app/). It doesn't try other reader inputs, and it can't tell whether your model is right.

It works offline, has no configuration file and sends nothing anywhere. It never prints the document, only the short
pieces that a message quotes. Control characters in those and in file names are printed as `\u001b`.

A new version of the renderer can report more than an old one. Use the version of `@vchernoy/activemd` that matches the
ActiveMD version of the site that shows your page; all ActiveMD packages share one version.
