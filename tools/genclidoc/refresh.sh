#!/usr/bin/env bash
# Copyright The ORAS Authors.
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
# http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

# Regenerates versioned_docs/version-<version>/commands/ with genclidoc for
# every version in versions.json, or only for the versions given as arguments.
#
# Usage: tools/genclidoc/refresh.sh [version ...]
#
# Each version is built against the oras release that versions-map names for
# it, in a fresh module, so the pages come from that release's own Cobra and
# pflag. One module cannot hold two oras versions, which is why genclidoc's
# go.mod is not used here. Needs network access to the Go module proxy.

set -euo pipefail

cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Map a short version (e.g., 1.2 or 1.4-preview) to an exact release (e.g., 1.2.3 or 1.4.0-beta.1).
map_version() {
    local exact
    # Appending "" forces a string comparison; awk would treat 1.1 and 1.10 as equal numbers.
    exact=$(awk -v version="$1" '$1 "" == version "" { print $2; exit }' versions-map)
    if [[ -z "$exact" ]]; then
        echo "Version $1 missing from versions-map file" >&2
        exit 1
    fi
    echo "$exact"
}

if [[ $# -gt 0 ]]; then
    versions=("$@")
else
    read -r -a versions <<<"$(tr '[]",\n' ' ' <versions.json)"
fi

for version in "${versions[@]}"; do
    exact=$(map_version "$version")
    docs="versioned_docs/version-${version}/commands"
    if [[ ! -d "$docs" ]]; then
        echo "$docs does not exist" >&2
        exit 1
    fi

    work="$tmp/$version"
    mkdir -p "$work/src" "$work/out"
    find tools/genclidoc -maxdepth 1 -name '*.go' ! -name '*_test.go' -exec cp {} "$work/src/" \;
    (
        cd "$work/src"
        export GOWORK=off
        go mod init github.com/oras-project/oras-www/tools/genclidoc 2>/dev/null
        go get "oras.land/oras@v${exact}"
        go mod tidy
        go run . -out "$work/out"
    )

    # Replace the pages only once the version generated cleanly. Files other
    # than .mdx, such as _category_.json, are kept.
    if ! compgen -G "$work/out/*.mdx" >/dev/null; then
        echo "genclidoc wrote no pages for $version" >&2
        exit 1
    fi
    find "$docs" -maxdepth 1 -name '*.mdx' -delete
    cp "$work/out"/*.mdx "$docs/"
    echo "Generated $docs from oras v${exact}"
done
