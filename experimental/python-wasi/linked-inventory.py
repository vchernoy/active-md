"""Local release-review evidence for the *trusted* #712 build, not a certified SBOM.

Usage: python linked-inventory.py /path/to/source-build-scratch /path/to/inventory.json
The source-build scratch must come from the reviewed build-source.sh, including its
own wasi-build.log and collected notices. Never use external/untrusted build logs.
No binary or raw linker map is published by this script.
"""
from __future__ import annotations

import hashlib
import json
import re
import shlex
import subprocess
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

ARTIFACT = json.loads(Path(__file__).with_name("artifact.json").read_text())
ARCHIVE_REF = re.compile(r"\s([^\s]+\.a)\(([^)]+)\):")
OBJECT_REF = re.compile(r"\s([^\s():]+\.o):")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def component_refs(text: str) -> tuple[dict[str, set[str]], set[str]]:
    archives: dict[str, set[str]] = defaultdict(set)
    for path, member in ARCHIVE_REF.findall(text):
        archives[path].add(member)
    return dict(archives), set(OBJECT_REF.findall(text))


def inventory(scratch: Path) -> dict:
    sdk = scratch / "wasi-sdk-24.0-x86_64-linux"
    build = scratch / "Python-3.14.11/cross-build/wasm32-wasip1"
    original = build / "python.wasm"
    zip_bytes = (scratch / "python.zip").read_bytes()
    wasm_bytes = original.read_bytes()
    if sha(zip_bytes) != ARTIFACT["sha256"] or sha(wasm_bytes) != ARTIFACT["wasmSHA256"]:
        raise ValueError("Runtime artifact does not match reviewed build")
    # Trusted build log emitted by the local CPython make invocation.
    cc = str(sdk / "bin/clang")
    lines = [line for line in (scratch / "wasi-build.log").read_text().splitlines()
             if line.startswith(cc + " ") and " -o python.wasm " in line]
    if len(lines) != 1:
        raise ValueError("Expected one exact trusted link command")
    args = shlex.split(lines[0])
    if args[0] != cc or args.count("-o") != 1 or args[args.index("-o")+1] != "python.wasm":
        raise ValueError("Unexpected trusted link command")
    if "-Wl,--max-memory=67108864" not in args or "-Wl,--strip-debug" not in args:
        raise ValueError("Missing reviewed link flags")
    link_map, saved = build / "python-link.map", build / "python.before-inventory.wasm"
    if saved.exists():
        raise ValueError("Interrupted prior inventory: restore build scratch first")
    args.insert(1, "-Wl,-Map=" + str(link_map))
    original.rename(saved)
    try:
        # Same output basename is required: Wasm custom name section encodes it.
        subprocess.run(args, cwd=build, check=True)
        if original.read_bytes() != wasm_bytes:
            raise ValueError("Link-map output is not byte-identical to the pinned runtime")
    finally:
        original.unlink(missing_ok=True)
        saved.rename(original)
    raw_map = link_map.read_text()
    archives, direct = component_refs(raw_map)

    def identify(reference: str) -> tuple[str, str]:
        path = (build / reference).resolve()
        if path.is_relative_to(sdk):
            normalized = "sdk/" + str(path.relative_to(sdk))
        elif path.is_relative_to(build):
            normalized = "cpython-build/" + str(path.relative_to(build))
        else:
            raise ValueError("Unexpected component outside trusted source/SDK build")
        return normalized, sha(path.read_bytes())

    libraries = {}
    for reference, members in archives.items():
        normalized, checksum = identify(reference)
        libraries[normalized] = {"sha256": checksum, "members": sorted(members)}
    objects = dict(identify(reference) for reference in direct)
    # Fail closed if the component set drifts; support deliberate review of a future build.
    expected = {"libHacl_HMAC.a", "libHacl_Hash_BLAKE2.a", "libHacl_Hash_MD5.a",
                "libHacl_Hash_SHA1.a", "libHacl_Hash_SHA2.a", "libHacl_Hash_SHA3.a",
                "libc.a", "libdl.a", "libexpat.a", "libmpdec.a",
                "libwasi-emulated-getpid.a", "libwasi-emulated-process-clocks.a",
                "libwasi-emulated-signal.a", "libclang_rt.builtins-wasm32.a"}
    if {Path(name).name for name in libraries} != expected or not objects:
        raise ValueError("Unexpected linked component set")
    with zipfile.ZipFile(scratch / "python.zip") as package:
        entries = {name: sha(package.read(name)) for name in sorted(package.namelist())}
    if len(entries) != ARTIFACT["entries"] or entries["python.wasm"] != ARTIFACT["wasmSHA256"]:
        raise ValueError("Unexpected archive contents")
    notices = scratch / "notices"
    notice_manifest = json.loads((notices / "manifest.json").read_text())
    for name, expected_hash in notice_manifest.items():
        if Path(name).name != name or sha((notices / name).read_bytes()) != expected_hash:
            raise ValueError("Unverified local notice file")
    return {"artifact": ARTIFACT, "linkedArchives": libraries, "directObjects": objects,
            "archiveEntries": entries, "noticeFiles": notice_manifest,
            "note": "Byte-identical map relink; linked objects and distributed paths are inventoried, not an attested source-level license SBOM."}


if __name__ == "__main__":
    source, output = map(Path, sys.argv[1:])
    result = inventory(source.resolve())
    output.write_text(json.dumps(result, sort_keys=True, indent=2) + "\n")
    print(f"Verified {len(result['linkedArchives'])} archives, {len(result['directObjects'])} direct objects, {len(result['archiveEntries'])} archive entries, {len(result['noticeFiles'])} notices")
