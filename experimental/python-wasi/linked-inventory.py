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
import tarfile
import zipfile
from collections import defaultdict
from pathlib import Path

ARTIFACT = json.loads(Path(__file__).with_name("artifact.json").read_text())
ARCHIVE_REF = re.compile(r"\s([^\s]+\.a)\(([^)]+)\):")
OBJECT_REF = re.compile(r"\s([^\s():]+\.o):")
NOTICE_SOURCES = json.loads((Path(__file__).parents[2] / "docs/evidence/708-opaque-wasi/notice-sources.json").read_text())
SOURCE_SHA256 = "700b6544c39dab58dcde2d9358e77a3408995aa1bf9fa6eb51105432fe4e6335"


def validate_notice_manifest(notices: Path, pinned: dict[str, str], generated: dict[str, str]) -> dict[str, str]:
    manifest = json.loads((notices / "manifest.json").read_text())
    expected = pinned | generated
    if not isinstance(manifest, dict) or not pinned or set(manifest) != set(expected) or len(expected) != len(pinned) + len(generated):
        raise ValueError("Missing or unexpected required notice files")
    for name, expected_hash in expected.items():
        if (Path(name).name != name or not re.fullmatch(r"[0-9a-f]{64}", expected_hash)
                or manifest[name] != expected_hash or sha((notices / name).read_bytes()) != expected_hash):
            raise ValueError(f"Unverified local notice file: {name}")
    return manifest


def verified_notice_inventory(scratch: Path) -> dict[str, str]:
    """Verify generated notice bytes against the original hash-pinned source tarball.

    This mirrors the reviewed #712 collector; a self-consistent attacker manifest
    cannot substitute a notice or omit required files. It isn't a complete license SBOM.
    """
    notices = scratch / "notices"
    pinned = {name: item["sha256"] for name, item in NOTICE_SOURCES.items()}
    for name, expected in pinned.items():
        if sha((notices / name).read_bytes()) != expected:
            raise ValueError(f"Unverified pinned notice: {name}")
    source = scratch / "Python-3.14.11.tar.xz"
    if sha(source.read_bytes()) != SOURCE_SHA256:
        raise ValueError("Source tarball doesn't match reviewed release")
    generated = {}
    sbom = json.loads((notices / "cpython-source.spdx.json").read_text())
    prefixes = ("Modules/expat/", "Modules/_hacl/", "Modules/_decimal/libmpdec/", "Lib/ctypes/macholib/")
    vendored = {item["fileName"]: next(x["checksumValue"] for x in item["checksums"] if x["algorithm"] == "SHA256")
                for item in sbom["files"] if item["fileName"].startswith(prefixes)}
    if len(vendored) != 137:
        raise ValueError("Unexpected pinned vendored-source file count")
    copied = {"LICENSE", "Doc/license.rst", "Modules/expat/COPYING"}
    header_dirs = ("Modules/_decimal/libmpdec/", "Modules/_hacl/")
    # One sequential pass through the verified XZ source, no extraction or repeated seeks.
    sources: dict[str, bytes] = {}
    with tarfile.open(source, "r|xz") as tar:
        prefix = "Python-3.14.11/"
        for member in tar:
            if not member.name.startswith(prefix) or not member.isfile():
                continue
            name = member.name[len(prefix):]
            if name not in copied and name not in vendored and not (
                    name.startswith(header_dirs) and Path(name).suffix in {".c", ".h"}):
                continue
            if name in sources:
                raise ValueError("Duplicate source entry")
            file = tar.extractfile(member)
            if file is None:
                raise ValueError(f"Missing source entry: {name}")
            with file:
                sources[name] = file.read()
    for name in copied:
        generated["cpython-" + name.replace("/", "-")] = sha(sources[name])
    headers: dict[str, list[str]] = {}
    for directory in header_dirs:
        for name in sorted(sources, key=Path):
            if name.startswith(directory) and Path(name).suffix in {".c", ".h"}:
                text = sources[name].decode("utf-8").replace("\r\n", "\n").replace("\r", "\n")
                match = re.match(r"\s*(/\*.*?\*/)", text, re.S)
                if match and re.search(r"copyright|license|redistribution", match[1], re.I):
                    headers.setdefault(match[1], []).append(name)
    if len(headers) != 4:
        raise ValueError("Unexpected vendored source notice inventory")
    contents = "\n\n".join("\n".join(paths) + "\n" + text for text, paths in headers.items()) + "\n"
    generated["cpython-vendored-source-notices.txt"] = sha(contents.encode("utf-8"))
    for name, expected in vendored.items():
        if sha(sources[name]) != expected:
            raise ValueError(f"SBOM source hash mismatch: {name}")
    generated["source-verification.json"] = sha((json.dumps({
        "verifiedVendoredSourceFiles": len(vendored),
        "upstreamNoticeDigests": NOTICE_SOURCES,
    }, indent=2) + "\n").encode("utf-8"))
    return validate_notice_manifest(notices, pinned, generated)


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
    notice_manifest = verified_notice_inventory(scratch)
    return {"artifact": ARTIFACT, "linkedArchives": libraries, "directObjects": objects,
            "archiveEntries": entries, "noticeFiles": notice_manifest,
            "note": "Byte-identical map relink; linked objects and distributed paths are inventoried, not an attested source-level license SBOM."}


if __name__ == "__main__":
    source, output = map(Path, sys.argv[1:])
    result = inventory(source.resolve())
    output.write_text(json.dumps(result, sort_keys=True, indent=2) + "\n")
    print(f"Verified {len(result['linkedArchives'])} archives, {len(result['directObjects'])} direct objects, {len(result['archiveEntries'])} archive entries, {len(result['noticeFiles'])} notices")
