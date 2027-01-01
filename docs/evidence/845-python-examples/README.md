# The Python examples on the pinned CPython/WASI build (#845)

**Research only.** No production code, no runtime enabled, no Python binary in the repository. Measured on 2027-01-01.

## Question

How many programs of the Python example collection could run in the bounded CPython/WASI guest of [#708](https://github.com/vchernoy/active-md/issues/708), before anyone decides whether ActiveMD should execute Python at all? [#686](https://github.com/vchernoy/active-md/issues/686) asked for a result per example; the evidence published for it used synthetic programs only.

## Result

| Corpus | Programs | Ran to the end | Same output as native CPython | With a clean `sys.argv` |
| --- | ---: | ---: | ---: | ---: |
| The commit named in #686 and #845 (`84a0519`) | 65 | 27 (42%) | 26 | 27 (42%) |
| The lessons as they are now (`aefc949`) | 63 | 36 (57%) | 35 | 39 (62%) |

In each corpus one more program ran to the end but prints something new on every run (a random value, a measured time), so its output can't be compared. **No other program that ran differed from native CPython.** In the old corpus, one of the 27 only says that it needs Windows. In the current one, the lessons about windows, devices and network services run an offline demonstration with made-up data by default, and that is what ran.

What stopped the others. Each program is counted once, by its first failure, so a program may need more than what it is listed under. The last column is for a clean `sys.argv`.

| First failure | Old, 65 | Now, 63 |
| --- | ---: | ---: |
| A third-party package (Pillow, requests, openpyxl, cryptography and others) | 19 | 13 |
| Reads files the reader would supply | 11 | 0 |
| Writes files, in a temporary directory | 0 | 7 |
| Needs command-line arguments | 3 | 2 |
| `tkinter` is not in the build | 3 | 0 |
| `sqlite3` is not in the build | 1 | 1 |
| Looks up a host name | 1 | 0 |
| `unittest.main()` finds no tests, because the guest runs the text with `exec` | 0 | 1 |

The limits of the guest stopped nothing: no timeout (3 s; the slowest run took 1.7 s on a busy 4-core machine), no truncated output (4 KiB; the longest was 1.6 KiB), no memory growth beyond the initial 40 MiB, and every source fits in 8 KiB.

Three things a future host could change without weakening the boundary:

- **`sys.argv`.** The guest passes its own two arguments, and the program sees them. Three current lessons fail only because of that.
- **A writable in-memory directory.** It is what the seven lessons lack first. Whether they then run is not tested.
- **`unittest`.** One lesson needs the program to be the real `__main__` module.

## Reading it against the decision rule

#845 proposes: when fewer than about half of the examples run, or the runnable ones are only algorithm snippets, prefer static highlighting and recorded outputs.

- **The commit #845 names:** 42%, below half. The rule says static.
- **The current lessons:** 57 to 62%, above half, so the count alone doesn't decide.
- **What running would add.** Of the 39 current lessons that can run, two read input from the reader. The other 37 need no input, so a run shows what a recorded output shows; one of them prints a measured time. Execution pays off only if readers edit the code.

**Recommendation:** keep Python out of the ActiveMD core. Publish the lessons with the highlighting that exists (#698) and recorded outputs, which need no sandbox, work offline and survive the single-file export. Go on with the gates of #708 only when readers should edit and run code; the files, packages and arguments above then set its scope. The decision is the maintainer's.

## Method

- **Guest:** `runGuest` of `experimental/python-wasi` at `e2b8fbf`, unchanged, in Node 22 with the browser host's limits for source, stdin, output, memory, startup and run time. The archive was built from the official sources with [`build-source.sh`](../708-opaque-wasi/build-source.sh); its manifest is byte-identical to the reviewed one (SHA-256 `e16f8caf…fa813`).
- **Reference:** native CPython 3.14.11 from the same build, with the same wrapper, arguments and stdin, in an empty directory and without site-packages.
- **Programs:** extracted by the corpus's own tool and run unchanged. The second variant sets `sys.argv=['example.py']` and then runs the program.
- **Same output** means the same stdout and stderr, not truncated.
- **Stdin:** the first input the corpus's own tests give a program. Files, arguments and mocks of those tests were not supplied, so "needs input files" means that the guest has no way to receive them, not that Python can't do the work.

Not covered: a browser run of the corpus (the guest's browser behaviour is measured in [708-opaque-wasi](../708-opaque-wasi/README.md)), phones, WebKit, and programs changed to fit the sandbox.

The corpus is in a private repository. Its programs, outputs and the table per lesson are not in this directory.

## Reproduce

```sh
bash docs/evidence/708-opaque-wasi/build-source.sh /tmp/wasi     # about 5 minutes
(cd experimental/python-wasi && npm ci)
(cd /path/to/python-examples && python3 tools/examples.py extract /tmp/examples)
node docs/evidence/845-python-examples/run.mjs /tmp/wasi/python.zip /tmp/examples \
  /tmp/wasi/Python-3.14.11/cross-build/x86_64-unknown-linux-gnu/python /tmp/rows.json /tmp/stdin.json
```

`stdin.json` is optional: `{ "1": ["first line", "second line"] }`, the lines each program reads, by its number. `rows.json` holds the programs' output, so keep it out of this repository.
