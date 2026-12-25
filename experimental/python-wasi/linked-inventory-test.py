"""Pure map parser regression; full inventory needs the independently built artifact."""
import runpy
from pathlib import Path

refs = runpy.run_path(str(Path(__file__).with_name("linked-inventory.py")))["component_refs"]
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
