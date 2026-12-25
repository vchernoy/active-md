"""Setup only: download pinned official Pyodide wheels and verify lockfile hashes.
No network imports while running Python in the browser.
"""
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen
base=Path("node_modules/pyodide")
lock=json.loads((base/"pyodide-lock.json").read_text())["packages"]
seen=set()
def visit(name):
    if name in seen:return
    for dep in lock[name].get("depends",[]):visit(dep)
    entry=lock[name]
    dest=base/entry["file_name"]
    if not dest.exists() or hashlib.sha256(dest.read_bytes()).hexdigest()!=entry["sha256"]:
        with urlopen("https://cdn.jsdelivr.net/pyodide/v314.0.8/full/"+dest.name, timeout=60) as source:
            data=source.read(20_000_001)
        if len(data)>20_000_000 or hashlib.sha256(data).hexdigest()!=entry["sha256"]:
            raise ValueError("unexpected wheel hash/size")
        dest.write_bytes(data)
    seen.add(name)
    print(name, dest.name, dest.stat().st_size, "verified")
for package in ("pillow","cryptography","micropip"):visit(package)
