"""Pure map parser regression; full inventory needs the independently built artifact."""
import runpy
import hashlib
import json
from tempfile import TemporaryDirectory
from pathlib import Path

module = runpy.run_path(str(Path(__file__).with_name("linked-inventory.py")))
refs = module["component_refs"]
sample = """
- 0 1 /tmp/sdk/lib/libc.a(memcpy.o):(memcpy)
- 1 1 /tmp/sdk/lib/libc.a(memcpy.o):(data)
- 2 1 /tmp/sdk/lib/libclang_rt.builtins-wasm32.a(muloti4.c.obj):(__muloti4)
- 3 1 Modules/_hacl/libHacl_HMAC.a(Hacl_HMAC.o):(foo)
- 4 1 Programs/python.o:(main)
- 5 1 /tmp/sdk/crt1-command.o:(_start)
- 6 1 <internal>:(__wasm_call_ctors)
"""
archives, objects = refs(sample)
assert archives == {"/tmp/sdk/lib/libc.a": {"memcpy.o"},
                    "/tmp/sdk/lib/libclang_rt.builtins-wasm32.a": {"muloti4.c.obj"},
                    "Modules/_hacl/libHacl_HMAC.a": {"Hacl_HMAC.o"}}
assert objects == {"Programs/python.o", "/tmp/sdk/crt1-command.o"}
print("Link-map parser archive/object deduplication passed")

# A manifest cannot mint its own trust by deleting files or hashing replacements.
validate = module["validate_notice_manifest"]
with TemporaryDirectory() as folder:
    directory = Path(folder)
    pinned_bytes, generated_bytes = b"pinned official notice", b"verified source notice"
    pinned = {"upstream": hashlib.sha256(pinned_bytes).hexdigest()}
    generated = {"source": hashlib.sha256(generated_bytes).hexdigest()}
    (directory / "upstream").write_bytes(pinned_bytes)
    (directory / "source").write_bytes(generated_bytes)
    expected = pinned | generated

    def write_manifest(value):
        (directory / "manifest.json").write_text(json.dumps(value))

    def reject(value):
        write_manifest(value)
        try:
            validate(directory, pinned, generated)
        except (ValueError, FileNotFoundError, TypeError):
            return
        raise AssertionError("Invalid notice manifest accepted")

    write_manifest(expected)
    assert validate(directory, pinned, generated) == expected
    for bad in ({}, pinned, generated, expected | {"../unexpected": "0" * 64},
                expected | {"source": "0" * 64}, []):
        reject(bad)
    replacement = b"attacker substitute"
    (directory / "upstream").write_bytes(replacement)
    reject(expected | {"upstream": hashlib.sha256(replacement).hexdigest()})
    (directory / "upstream").write_bytes(pinned_bytes)
    (directory / "source").unlink()
    reject(expected)
print("Required notice set, independently pinned digests, deletion/substitution rejection passed")
