"""Package only the audited source build; no transformation of WASM memory limits."""
from __future__ import annotations

import datetime
import hashlib
import json
import os
from pathlib import Path
import sys
import zipfile


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def zip_date_time() -> tuple[int, int, int, int, int, int]:
    epoch = int(os.environ.get('SOURCE_DATE_EPOCH', '1796745600'))
    dt = datetime.datetime.fromtimestamp(epoch, tz=datetime.timezone.utc)
    return (dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second)


def main() -> None:
    source, output = map(Path, sys.argv[1:])
    wasm = source / 'cross-build/wasm32-wasip1/python.wasm'
    entries: dict[str, bytes] = {'python.wasm': wasm.read_bytes()}
    excluded = {'test', 'tests', '__pycache__', 'ensurepip', 'idlelib', 'tkinter', 'turtledemo'}
    stamp = zip_date_time()
    for file in sorted((source / 'Lib').rglob('*')):
        relative = file.relative_to(source / 'Lib')
        if not file.is_file() or file.is_symlink() or excluded.intersection(relative.parts):
            continue
        entries[f'lib/{relative.as_posix()}'] = file.read_bytes()
    with zipfile.ZipFile(output / 'python.zip', mode='w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, value in sorted(entries.items()):
            metadata = zipfile.ZipInfo(name, date_time=stamp)
            metadata.create_system = 3
            metadata.external_attr = 0o100644 << 16
            metadata.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(metadata, value, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    raw = (output / 'python.zip').read_bytes()
    manifest = {'version': '3.14.11', 'sha256': digest(raw), 'archiveBytes': len(raw),
                'unpackedBytes': sum(map(len, entries.values())), 'entries': len(entries),
                'wasmBytes': len(entries['python.wasm']), 'wasmSHA256': digest(entries['python.wasm'])}
    (output / 'artifact.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(manifest, indent=2))


if __name__ == '__main__':
    main()
