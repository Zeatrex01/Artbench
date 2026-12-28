# Optional Rust catalog matcher

The Python catalog can hand one batch to a Rust library when at least 512 rows remain after filters and every term is a recognized kind or translated token. This covers queries like `kapı açılma sesi`. It applies to project catalog requests through the local API, MCP and CLI. The browser filters its in-memory list separately.

Build from trusted source with an installed Rust compiler and linker. The app never compiles, downloads or looks for libraries in projects. The library runs in the Python process. Only set the variable to an absolute path you control.

Linux example from the repository root (tested with rustc 1.85.1 on x86-64):

```sh
mkdir -p dist
rustc --edition 2021 --crate-type cdylib -O -C strip=symbols -C panic=abort native/search.rs -o dist/libartbench_search.so
export ARTBENCH_SEARCH_LIB="$PWD/dist/libartbench_search.so"
```

Windows PowerShell with a configured Rust toolchain (untested):

```powershell
New-Item -ItemType Directory -Force dist
rustc --edition 2021 --crate-type cdylib -O -C strip=symbols -C panic=abort native/search.rs -o dist/artbench_search.dll
$env:ARTBENCH_SEARCH_LIB = (Resolve-Path dist/artbench_search.dll).Path
```

Start Artbench from the same shell. Unset the variable and restart to disable. Missing or unloadable libraries, smaller batches, numeric, quoted and free-text searches use Python. Python folds non-ASCII input. Individual paths still containing non-ASCII after folding use Python to preserve Unicode boundaries. The library stores no data and performs no I/O. A batch temporarily copies the paths and kinds into one byte buffer. It is never used to decide whether a file may be deleted or archived.

## Local measurements

The benchmark alternates both paths over 10,000 synthetic rows, checks exact ordered results and pagination, then reports 20 timed samples per mode after three warmups. Timing includes packing and decoding, excludes project scans, library startup and transport. This measures five specific queries on a repeated fixture. It does not predict full application speed.

| Query | Hits | Python median ms | Rust median ms | Python p95 ms | Rust p95 ms |
|---|---:|---:|---:|---:|---:|
| kapı açılma sesi | 2500 | 13.13 | 5.12 | 19.31 | 6.74 |
| ahşap sandık doku | 2500 | 12.70 | 5.76 | 16.02 | 8.94 |
| kapı model | 2500 | 13.03 | 5.04 | 15.43 | 10.32 |
| ses | 5000 | 9.66 | 5.33 | 12.95 | 7.03 |
| sahne | 0 | 17.34 | 7.27 | 20.57 | 7.41 |
