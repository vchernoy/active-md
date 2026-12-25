"""Verify outputs from the eight original synthetic browser probe modes."""
import json
from pathlib import Path
import subprocess
import sys

modes = ("probe", "warm", "memory", "isolation", "bridge", "bound", "trace", "replay")
results = {mode: json.loads(Path(f"result-{mode}.json").read_text()) for mode in modes}
assert all(result["externalRequests"] == 0 for result in results.values())
reference_lines = subprocess.check_output([sys.executable, "trace-demo.py"], text=True).splitlines()
reference = json.loads(reference_lines[1][11:])
replay = json.loads(Path("replay-data.json").read_text())
assert replay["events"] == reference["events"]
assert replay["finalOutput"] == reference_lines[0]
for runtime in ("pyodide", "micro", "microtrace"):
    info, warm, memory, isolation, bridge, trace = (
        results[mode][runtime] for mode in ("probe", "warm", "memory", "isolation", "bridge", "trace")
    )
    assert info["ok"] and warm["ok"] and len(warm["samples"]) == 30
    assert "js True False False" in info["out"]
    assert isolation["a"]["ok"] and isolation["b"]["ok"]
    assert isolation["a"]["out"] == "fresh False\n" and isolation["b"]["out"] == "fresh False False\n"
    assert isolation["loop"]["timeout"] and isolation["loop"]["ready"]
    assert bridge["bridge"]["ok"]
    assert bridge["bridge"]["out"] == "network blocked JsException\noutside virtual fixture missing\n"
    assert not bridge["output"]["ok"] and bridge["output"]["out"] == ""
    assert trace["ok"]
    if runtime == "pyodide":
        assert memory["ok"] and memory["memory"] == memory["ready"]["memory"]
    else:
        assert not memory["ok"] and "MemoryError" in memory["error"]
    if runtime != "microtrace":
        bound = results["bound"][runtime]
        assert bound["a"]["out"] == "6\n" and bound["b"]["out"] == "10\n" and not bound["c"]["ok"]
    if runtime == "micro":
        assert trace["out"] == "TRACE_UNAVAILABLE\n"
    else:
        lines = trace["out"].splitlines()
        captured = json.loads(lines[1][11:])
        assert lines[0] == reference_lines[0] and not captured["truncated"]
        if runtime == "pyodide":
            assert captured == reference
        else:
            assert not captured["locals"] and len(captured["events"]) == 68
    print(runtime, "synthetic assertions pass")
print("All eight browser modes, reference trace and replay assertions pass")
