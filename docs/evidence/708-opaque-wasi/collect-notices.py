"""Collect offline release-review evidence; do not put notices or binaries on the demo server."""
from __future__ import annotations
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    source, dest = map(Path, sys.argv[1:])
    dest.mkdir(exist_ok=True)
    sources = json.loads(Path(__file__).with_name('notice-sources.json').read_text())
    for name, item in sources.items():
        target = dest / name
        if not target.exists():
            subprocess.run(['curl', '-fL', '--retry', '2', '--max-time', '120', '-o', str(target), item['url']], check=True)
        if sha(target) != item['sha256']:
            raise ValueError(f'Unverified notice: {name}')
    for name in ['LICENSE', 'Doc/license.rst', 'Modules/expat/COPYING']:
        shutil.copyfile(source / name, dest / ('cpython-' + name.replace('/', '-')))
    # CPython's release documentation explicitly says its list is incomplete. Preserve
    # the full leading license comments of the embedded crypto/decimal sources too.
    headers: dict[str, list[str]] = {}
    for directory in ['Modules/_decimal/libmpdec', 'Modules/_hacl']:
        for file in sorted((source / directory).rglob('*')):
            if file.is_file() and file.suffix in {'.c', '.h'}:
                match = re.match(r'\s*(/\*.*?\*/)', file.read_text(encoding='utf-8', errors='strict'), re.S)
                if match and re.search(r'copyright|license|redistribution', match[1], re.I):
                    headers.setdefault(match[1], []).append(str(file.relative_to(source)))
    (dest / 'cpython-vendored-source-notices.txt').write_text('\n\n'.join('\n'.join(paths)+'\n'+text for text,paths in headers.items())+'\n')
    # Compare official SBOM hashes against source tarball files for the linked vendored packages.
    sbom = json.loads((dest / 'cpython-source.spdx.json').read_text())
    prefixes = ('Modules/expat/', 'Modules/_hacl/', 'Modules/_decimal/libmpdec/', 'Lib/ctypes/macholib/')
    checked = 0
    for item in sbom['files']:
        name = item['fileName']
        if name.startswith(prefixes):
            expected = next((x['checksumValue'] for x in item['checksums'] if x['algorithm'] == 'SHA256'), None)
            if expected is None:
                raise ValueError(f'Missing SHA256 checksum in SBOM for: {name}')
            if sha(source / name) != expected:
                raise ValueError(f'SBOM source hash mismatch: {name}')
            checked += 1
    if not checked:
        raise ValueError('No vendored files matched the SBOM')
    (dest / 'source-verification.json').write_text(json.dumps({'verifiedVendoredSourceFiles':checked,'upstreamNoticeDigests':sources}, indent=2)+'\n')
    manifest = {p.name: sha(p) for p in sorted(dest.iterdir()) if p.is_file() and p.name != 'manifest.json'}
    (dest / 'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n')
    print(f'Checked {checked} vendored source SBOM hashes, {len(headers)} distinct source notices, {len(manifest)} provenance files')


if __name__ == '__main__':
    main()
