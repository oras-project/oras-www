#!/usr/bin/env node
/*
 * Copyright The ORAS Authors.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Updates the docs of a documented minor version for a new ORAS CLI patch
// release. The command reference is regenerated separately, with
// tools/genclidoc/refresh.sh.
//
// Usage:
//   node tools/bump-patch.js plan <tag>...  prints, as a JSON array, the newest
//                                           new patch release of each documented
//                                           minor version among the tags
//   node tools/bump-patch.js <X.Y.Z>        updates versions-map and the pinned
//                                           versions, and prints the previous
//                                           patch, or an empty line when there
//                                           is nothing to do
//
// Run it from the repository root.

const fs = require('node:fs');
const path = require('node:path');

// The pinned versions of a minor's docs, matched by the text around them so
// that lines describing history (for example "v1.4.0 or later") are left alone.
// Each entry is a file in versioned_docs/version-X.Y and the text before and
// after the version.
const PINS = {
  'installation.mdx': [
    ['installation steps of ORAS CLI `v', '`'],
    ['VERSION="', '"'],
    ['set "VERSION=', '"'],
    ['winget install oras --version ', '\n'],
    ['go install oras.land/oras/cmd/oras@v', '\n'],
    ['ghcr.io/oras-project/oras:v', ' help'],
    ['ghcr.io/oras-project/oras:v', "'"],
    ['version: ', '\n'],
    ['Version:        ', '\n'],
  ],
  'how_to_guides/verifying_binaries.mdx': [
    ['The following steps use `v', '`'],
    ['oras_', '_checksums.txt'],
    ['oras_', '_linux_amd64.tar.gz'],
    ['refs/tags/v', '\n'],
    ['refs/tags/v', '`'],
  ],
  'how_to_guides/go_script.mdx': [['oras.land/oras@v', '\n']],
  'how_to_guides/registry_connections.mdx': [['"User-Agent": "oras/', '"']],
};

// The install snippet on the home page, which follows the latest minor.
const HOMEPAGE = path.join('src', 'components', 'ORAS_CLI', 'index.jsx');
const HOMEPAGE_PINS = [['VERSION=\\"', '\\"']];

// Lines that may keep the previous patch because they describe when something
// changed, not which release to install.
function isHistory(line, version) {
  return [`Starting with v${version}`, `Starting with \`v${version}\``, `v${version} or later`, `In ORAS CLI v${version}`].some(
    (text) => line.includes(text),
  );
}

const RELEASE = /^(\d+)\.(\d+)\.(\d+)$/;

function readVersions(root) {
  const versions = JSON.parse(fs.readFileSync(path.join(root, 'versions.json'), 'utf8'));
  const map = new Map();
  for (const line of fs.readFileSync(path.join(root, 'versions-map'), 'utf8').split('\n')) {
    const [version, exact] = line.trim().split(/\s+/);
    if (version) {
      map.set(version, exact);
    }
  }
  return { versions, map };
}

function patchOf(release) {
  return Number(RELEASE.exec(release)[3]);
}

// planPatches returns the newest patch release among tags (vX.Y.Z) of each
// documented minor version that versions-map does not have yet.
function planPatches(root, tags) {
  const { versions, map } = readVersions(root);
  const releases = tags.filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag)).map((tag) => tag.slice(1));
  const planned = [];
  for (const version of versions) {
    const documented = map.get(version);
    if (!RELEASE.test(documented || '')) {
      continue;
    }
    const newest = releases
      .filter((release) => release.split('.').slice(0, 2).join('.') === version)
      .reduce((best, release) => (patchOf(release) > patchOf(best) ? release : best), documented);
    if (newest !== documented) {
      planned.push(newest);
    }
  }
  return planned;
}

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'commands' ? [] : walk(file);
    }
    return /\.(md|mdx|json)$/.test(entry.name) ? [file] : [];
  });
}

// bumpPatch updates the docs of minor version X.Y for release X.Y.Z and
// returns the previous patch. It returns an empty string, and changes nothing,
// when X.Y is not documented or already documents X.Y.Z or a newer patch. It
// throws, before writing anything, when the previous patch is left anywhere
// other than a history line.
function bumpPatch(root, release) {
  if (!RELEASE.test(release)) {
    throw new Error(`unexpected release ${JSON.stringify(release)}`);
  }
  const version = release.split('.').slice(0, 2).join('.');
  const { versions, map } = readVersions(root);
  const previous = map.get(version);
  if (!versions.includes(version) || !RELEASE.test(previous || '') || patchOf(previous) >= patchOf(release)) {
    return '';
  }

  const docs = path.join(root, 'versioned_docs', `version-${version}`);
  const pins = new Map(Object.entries(PINS).map(([file, list]) => [path.join(docs, file), list]));
  // The homepage follows the latest release; preview versions don't count.
  if (versions.find((v) => !v.endsWith('-preview')) === version) {
    pins.set(path.join(root, HOMEPAGE), HOMEPAGE_PINS);
  }

  // Read and rewrite everything in memory first, so a failed check below
  // leaves every file as it was.
  const homepage = path.join(root, HOMEPAGE);
  if (pins.has(homepage) && !fs.readFileSync(homepage, 'utf8').includes(`VERSION=\\"${previous}\\"`)) {
    throw new Error(`${HOMEPAGE} does not install ${previous}, the version versions-map documents for ${version}`);
  }
  const changed = new Map();
  for (const file of [...walk(docs), ...(pins.has(homepage) ? [homepage] : [])]) {
    const text = fs.readFileSync(file, 'utf8');
    let updated = text;
    for (const [before, after] of pins.get(file) || []) {
      updated = updated.replaceAll(before + previous + after, before + release + after);
    }
    changed.set(file, updated);
  }

  const old = new RegExp(`(?<![\\d.])${previous.replaceAll('.', '\\.')}(?!\\d)`);
  const leftovers = [];
  for (const [file, text] of changed) {
    text.split('\n').forEach((line, i) => {
      if (old.test(line) && !isHistory(line, previous)) {
        leftovers.push(`${path.relative(root, file)}:${i + 1}: ${line}`);
      }
    });
  }
  if (leftovers.length > 0) {
    throw new Error(`${previous} is still in places that are not known pins or history lines:\n${leftovers.join('\n')}`);
  }

  for (const [file, text] of changed) {
    if (text !== fs.readFileSync(file, 'utf8')) {
      fs.writeFileSync(file, text);
    }
  }
  const mapFile = path.join(root, 'versions-map');
  const lines = fs.readFileSync(mapFile, 'utf8').split('\n');
  fs.writeFileSync(
    mapFile,
    lines.map((line) => (line.trim().split(/\s+/)[0] === version ? `${version} ${release}` : line)).join('\n'),
  );
  return previous;
}

if (require.main === module) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'plan') {
    console.log(JSON.stringify(planPatches(process.cwd(), rest)));
  } else {
    console.log(bumpPatch(process.cwd(), command));
  }
}

module.exports = { bumpPatch, planPatches };
