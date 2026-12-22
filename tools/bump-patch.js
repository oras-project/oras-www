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
// tools/genclidoc/refresh.sh. tools/add-minor.js uses the same pin rewrite
// when it adds a minor version.
//
// Usage:
//   node tools/bump-patch.js plan <tag>...  prints, as a JSON array, the newest
//                                           new patch release of each documented
//                                           minor version among the tags
//   node tools/bump-patch.js <X.Y.Z> <samples>
//                                           updates versions-map, the pinned
//                                           versions and the sample output, and
//                                           prints the previous patch, or an
//                                           empty line when there is nothing to
//                                           do. <samples> is the output of
//                                           tools/release-samples.sh <X.Y.Z>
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

const INSTALLATION = 'installation.mdx';
const VERIFYING = path.join('how_to_guides', 'verifying_binaries.mdx');

// replaceSamples replaces each sample, given as the text before it, a pattern
// for its value, the text after it and the new value. It throws unless each one
// is in `text` exactly once.
function replaceSamples(text, page, samples) {
  return samples.reduce((updated, [before, value, after, replacement]) => {
    const parts = updated.split(new RegExp(`(?<=${escapeRegExp(before)})${value}(?=${escapeRegExp(after)})`));
    if (parts.length !== 2) {
      throw new Error(`expected one sample in ${page} after ${JSON.stringify(before.trim())}, found ${parts.length - 1}`);
    }
    return parts.join(replacement);
  }, text);
}

// gpg's date format, in UTC: "Mon Sep  8 04:49:30 2025 UTC".
function formatSignedAt(seconds) {
  const [weekday, day, month, year, time] = new Date(seconds * 1000).toUTCString().replace(',', '').split(' ');
  return `${weekday} ${month} ${day.replace(/^0/, ' ')} ${time} ${year} UTC`;
}

// rewriteVerifySample puts the release's digest and signature time in the
// sample output of verifying_binaries.mdx. The lines are found by the commands
// of that release, so the expired key example keeps its own signature time.
function rewriteVerifySample(text, release, { digest, signedAt } = {}) {
  if (!/^sha256:[0-9a-f]{64}$/.test(digest || '')) {
    throw new Error(`unexpected digest ${JSON.stringify(digest)} for ${release}`);
  }
  if (!Number.isSafeInteger(signedAt) || signedAt <= 0) {
    throw new Error(`unexpected signature time ${JSON.stringify(signedAt)} for ${release}`);
  }
  const checksums = `oras_${release}_checksums.txt`;
  return replaceSamples(text, VERIFYING, [
    [`$ gpg --verify ${checksums}.asc ${checksums}\ngpg: Signature made `, '.+', '\n', formatSignedAt(signedAt)],
    ['\nLoaded digest ', 'sha256:[0-9a-f]{64}', ` for file://oras_${release}_linux_amd64.tar.gz\n`, digest],
  ]);
}

// rewriteInstallSample puts the Go version `go install` needs, and the Go
// version and commit the release was built from, in installation.mdx.
function rewriteInstallSample(text, release, { goMinimum, goVersion, gitCommit } = {}) {
  if (!/^\d+\.\d+(\.\d+)?$/.test(goMinimum || '')) {
    throw new Error(`unexpected go directive ${JSON.stringify(goMinimum)} for ${release}`);
  }
  if (!/^go\d+\.\d+(\.\d+)?$/.test(goVersion || '')) {
    throw new Error(`unexpected Go version ${JSON.stringify(goVersion)} for ${release}`);
  }
  if (!/^[0-9a-f]{40}$/.test(gitCommit || '')) {
    throw new Error(`unexpected commit ${JSON.stringify(gitCommit)} for ${release}`);
  }
  return replaceSamples(text, INSTALLATION, [
    ['If you have [Go](https://go.dev/) ', '[\\d.]+', ' or later installed', goMinimum],
    ['\nGo version:     ', 'go[\\d.]+', '\n', goVersion],
    ['\nGit commit:     ', '[0-9a-f]{40}', '\n', gitCommit],
  ]);
}

// Lines that may keep the previous patch because they describe when something
// changed, not which release to install.
function isHistory(line, version) {
  return [`Starting with v${version}`, `Starting with \`v${version}\``, `v${version} or later`, `In ORAS CLI v${version}`].some(
    (text) => line.includes(text),
  );
}

const RELEASE = /^(\d+)\.(\d+)\.(\d+)$/;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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

// rewritePins returns the new contents of the pages under `docs`, with the
// known pins moved from `previous` to `release`. `extraFrom` lists other
// releases those same pins may still name, such as a preview's beta. When
// `homepage` is set, that file is moved from `homepageFrom` (defaults to
// `previous`) to `release`. `samples` holds the release's values for the sample
// output. It reads every page and throws, before any caller writes, when a
// version it replaced is still somewhere that is not a known pin or a history
// line, or when the sample output can't be updated.
function rewritePins(docs, previous, release, { homepage, homepageFrom = previous, extraFrom = [], root, samples, versionLabel } = {}) {
  if (!root) {
    throw new Error('root is required');
  }
  if (homepage && !fs.readFileSync(homepage, 'utf8').includes(`VERSION=\\"${homepageFrom}\\"`)) {
    const where = versionLabel ? `, the version versions-map documents for ${versionLabel}` : '';
    throw new Error(`${HOMEPAGE} does not install ${homepageFrom}${where}`);
  }

  const docFroms = [previous, ...extraFrom.filter((version) => version && version !== previous)];
  const pins = new Map(Object.entries(PINS).map(([file, list]) => [path.join(docs, file), list]));

  const changed = new Map();
  for (const file of [...walk(docs), ...(homepage ? [homepage] : [])]) {
    const text = fs.readFileSync(file, 'utf8');
    let updated = text;
    if (homepage && file === homepage) {
      for (const [before, after] of HOMEPAGE_PINS) {
        updated = updated.replaceAll(`${before}${homepageFrom}${after}`, `${before}${release}${after}`);
      }
    } else if (pins.has(file)) {
      for (const from of docFroms) {
        for (const [before, after] of pins.get(file)) {
          updated = updated.replaceAll(`${before}${from}${after}`, `${before}${release}${after}`);
        }
      }
    }
    changed.set(file, updated);
  }
  for (const [page, rewrite] of [[INSTALLATION, rewriteInstallSample], [VERIFYING, rewriteVerifySample]]) {
    const file = path.join(docs, page);
    changed.set(file, rewrite(changed.get(file) || '', release, samples));
  }

  const leftovers = [];
  let label = previous;
  for (const [file, text] of changed) {
    const needles = homepage && file === homepage ? [homepageFrom] : docFroms;
    for (const needle of needles) {
      const old = new RegExp(`(?<![\\d.])${escapeRegExp(needle)}(?!\\d)`);
      text.split('\n').forEach((line, i) => {
        if (old.test(line) && !isHistory(line, needle)) {
          if (leftovers.length === 0) {
            label = needle;
          }
          leftovers.push(`${path.relative(root, file)}:${i + 1}: ${line}`);
        }
      });
    }
  }
  if (leftovers.length > 0) {
    throw new Error(`${label} is still in places that are not known pins or history lines:\n${leftovers.join('\n')}`);
  }
  return changed;
}

// bumpPins writes the rewritePins result. Callers that copy a version first
// use rewritePins so a failed check never creates the copy.
function bumpPins(docs, previous, release, options) {
  const changed = rewritePins(docs, previous, release, options);
  for (const [file, text] of changed) {
    if (text !== fs.readFileSync(file, 'utf8')) {
      fs.writeFileSync(file, text);
    }
  }
}

// bumpPatch updates the docs of minor version X.Y for release X.Y.Z and
// returns the previous patch. It returns an empty string, and changes nothing,
// when X.Y is not documented or already documents X.Y.Z or a newer patch. It
// throws, before writing anything, when the previous patch is left anywhere
// other than a history line, or when the sample output can't be updated.
function bumpPatch(root, release, samples) {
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
  // The homepage follows the latest release; preview versions don't count.
  const homepage = versions.find((v) => !v.endsWith('-preview')) === version ? path.join(root, HOMEPAGE) : undefined;
  bumpPins(docs, previous, release, { homepage, root, samples, versionLabel: version });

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
    console.log(bumpPatch(process.cwd(), command, JSON.parse(rest[0] || '{}')));
  }
}

module.exports = { bumpPatch, bumpPins, planPatches, readVersions, rewritePins, walk, HOMEPAGE };
