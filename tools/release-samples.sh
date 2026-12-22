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

# Prints, as JSON, the values of a published ORAS CLI release that the docs
# show in sample output. tools/bump-patch.js and tools/add-minor.js take it as
# their last argument.
#
# Usage: ./tools/release-samples.sh <X.Y.Z>
# Needs gh, with GH_TOKEN set or logged in, gpg and jq. No key is needed to
# read the signature time and key ID.

set -euo pipefail

release="$1"
repo=oras-project/oras

digest=$(gh api "repos/${repo}/releases/tags/v${release}" \
  --jq ".assets[] | select(.name == \"oras_${release}_linux_amd64.tar.gz\") | .digest")
packets=$(gh release download "v${release}" --repo "$repo" \
  --pattern "oras_${release}_checksums.txt.asc" --output - | gpg --list-packets)
signed_at=$(sed -nE 's/^.*version [0-9]+, created ([0-9]+),.*$/\1/p' <<<"$packets")
key_id=$(sed -nE 's/^:signature packet: .*keyid ([0-9A-F]{16})$/\1/p' <<<"$packets")

if [[ ! "$digest" =~ ^sha256:[0-9a-f]{64}$ || ! "$signed_at" =~ ^[0-9]+$ || ! "$key_id" =~ ^[0-9A-F]{16}$ ]]; then
  echo "unexpected values for ${release}: digest='${digest}' signed_at='${signed_at}' key_id='${key_id}'" >&2
  exit 1
fi

jq -cn --arg digest "$digest" --argjson signedAt "$signed_at" --arg keyID "$key_id" \
  '{digest: $digest, signedAt: $signedAt, keyID: $keyID}'
