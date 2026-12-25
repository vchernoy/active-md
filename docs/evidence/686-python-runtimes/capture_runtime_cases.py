"""Research fixture capture. Reuse existing offline mocks; only copy disposable practice files."""
import base64
import json
import unittest
import sys
from pathlib import Path
corpus = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path("corpus").resolve()
sys.path.insert(0,str(corpus/"tools"))
import test_examples as tests
from examples import examples

original = tests.execute
cases = []
external_patches = {2, 8, 11, 13, 17, 21}
optional = {5, 12, 16, 26, 32, 41, 43, 46, 48}
def snapshot():
    out = {}
    for p in sorted(Path(".").rglob("*")):
        if p.is_file() and not p.is_symlink():
            data = p.read_bytes()
            if len(data) > 500_000:
                raise ValueError("fixture too large")
            out[str(p)] = base64.b64encode(data).decode("ascii")
    return out
def capture(number, inputs=(), argv=(), modules=None):
    before = snapshot()
    result = None
    error = None
    try:
        result = original(number, inputs=inputs, argv=argv, modules=modules)
        return result
    except Exception as exc:
        error = type(exc).__name__
        raise
    finally:
        cases.append({"number": number, "inputs": list(inputs), "argv": list(argv), "files": before,
                      "result": result, "error": error, "after": snapshot(),
                      "mocked": bool(modules) or number in external_patches,
                      "optional": number in optional})
tests.execute = capture
run = unittest.TextTestRunner(verbosity=1).run(unittest.defaultTestLoader.loadTestsFromTestCase(tests.SmokeTests))
assert run.wasSuccessful()
# Each independent program, first successful deterministic case (preserve all execution metadata to audit selection).
programs = {n: code for n, _, code in examples()}
selected = []
for n in programs:
    options = [x for x in cases if x["number"] == n and x["error"] is None]
    if not options:
        selected.append({"number":n, "notCaptured":True, "code":programs[n]})
        continue
    case = options[0].copy()
    case["code"] = programs[n]
    selected.append(case)
output = Path("cases.json").resolve()
output.write_text(json.dumps(selected), encoding="utf-8")
print("captured",len(selected),"unmocked",sum(not x.get("mocked",True) for x in selected))
