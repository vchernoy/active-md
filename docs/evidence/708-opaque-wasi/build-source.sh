#!/usr/bin/env bash
# Research-only. Run in a fresh Linux x86_64 scratch directory, never a checkout.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
[[ $# = 1 && $(uname -m) = x86_64 && $(uname -s) = Linux ]] || { echo "usage: $0 NEW_SCRATCH_DIR (Linux x86_64)" >&2; exit 2; }
mkdir -- "$1"
cd -- "$1"
export SOURCE_DATE_EPOCH=1796745600 TZ=UTC LC_ALL=C
fetch() { local url=$1 file=$2 digest=$3; curl -fL --retry 2 --max-time 240 -o "$file" "$url"; printf '%s  %s\n' "$digest" "$file" | sha256sum -c -; }
fetch https://www.python.org/ftp/python/3.14.11/Python-3.14.11.tar.xz Python-3.14.11.tar.xz 700b6544c39dab58dcde2d9358e77a3408995aa1bf9fa6eb51105432fe4e6335
# SDK v24 release asset 183500904 predates GitHub published checksums. This observed
# digest was matched by two official download routes, NOT publisher attestation.
fetch https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-24/wasi-sdk-24.0-x86_64-linux.tar.gz sdk.tar.gz c6c38aab56e5de88adf6c1ebc9c3ae8da72f88ec2b656fb024eda8d4167a0bc5
tar -xf Python-3.14.11.tar.xz
tar -xf sdk.tar.gz
export WASI_SDK_PATH="$PWD/wasi-sdk-24.0-x86_64-linux"
"$WASI_SDK_PATH/bin/clang" --version
"$WASI_SDK_PATH/bin/wasm-ld" --version
cd Python-3.14.11
# Use the upstream configure steps; avoid its unbounded CPU-count parallelism.
python3 Tools/wasm/wasi configure-build-python -- --without-ensurepip > ../native-config.log 2>&1
make -C cross-build/x86_64-unknown-linux-gnu -j2 all > ../native-build.log 2>&1
cross-build/x86_64-unknown-linux-gnu/python --version
# This helper is not the guest execution boundary. Make runs the native build Python;
# false is deliberately used for the unused host runner (never run python.sh).
LDFLAGS='-Wl,--max-memory=67108864 -Wl,--strip-debug' python3 Tools/wasm/wasi configure-host --host-runner false -- --without-ensurepip --disable-test-modules > ../wasi-config.log 2>&1
make -C cross-build/wasm32-wasip1 -j2 all > ../wasi-build.log 2>&1
cd ..
python3 "$here/package-source.py" "$PWD/Python-3.14.11" "$PWD"
python3 "$here/collect-notices.py" "$PWD/Python-3.14.11" "$PWD/notices"
# Never silently re-pin a different build. Inspect a mismatched manifest before proceeding.
cmp "$PWD/artifact.json" "$here/artifact.json"
