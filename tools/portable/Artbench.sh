#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ "$#" -eq 0 ]; then
    set -- --app
fi
exec ./python/bin/python3.12 -E -s -B -m artbench "$@"
