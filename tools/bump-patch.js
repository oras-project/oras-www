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

// Updates the docs for a new ORAS CLI release: a patch of a documented minor
// version, or a new minor version. The command reference is regenerated
// separately, with tools/genclidoc/refresh.sh.
//
// Usage:
//   node tools/bump-patch.js plan <tag>...  prints, as a JSON array, the releases
//                                           among the tags that need a docs
//                                           update: the newest release of the
//                                           newest new minor version, and the
//                                           newest new patch release of each
//                                           documented minor
//   node tools/bump-patch.js <X.Y.Z>        updates the docs for the release and
//                                           prints the release the docs pinned
//                                           before, or an empty line when there
//                                           is nothing to do
//   node tools/bump-patch.js mentions <version> <minor> <X.Y.Z>
//                                           prints the lines olderMentions finds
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

function minorOf(release) {
  return release.split('.').slice(0, 2).join('.');
}

function compareMinors(a, b) {
  const [aMajor, aMinor] = a.split('.').map(Number);
  const [bMajor, bMinor] = b.split('.').map(Number);
  return aMajor - bMajor || aMinor - bMinor;
}

// latestMinor is the newest documented minor version; previews don't count.
function latestMinor(versions) {
  return versions.find((version) => !version.endsWith('-preview'));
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

// planReleases returns the newest release among tags of the newest minor
// version that is newer than every documented one, followed by the result of
// planPatches.
function planReleases(root, tags) {
  const { versions } = readVersions(root);
  const latest = latestMinor(versions);
  const newer = tags
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
    .map((tag) => tag.slice(1))
    .filter((release) => latest && compareMinors(minorOf(release), latest) > 0)
    .sort((a, b) => compareMinors(minorOf(a), minorOf(b)) || patchOf(a) - patchOf(b));
  return [...newer.slice(-1), ...planPatches(root, tags)];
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

function docsPins(docs) {
  return (file) => PINS[path.relative(docs, file).split(path.sep).join('/')] || [];
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// rewritePins returns the text of each file with previous replaced by release
// in the places pinsOf(file) lists, and with any prerelease of prereleasesOf,
// when given. It writes nothing, and throws when previous is left anywhere
// other than a history line.
function rewritePins(root, files, pinsOf, previous, release, prereleasesOf) {
  const prerelease = prereleasesOf && `${escapeRegExp(prereleasesOf)}\\.\\d+-[0-9A-Za-z.]+`;
  const changed = new Map();
  for (const file of files) {
    let text = fs.readFileSync(file, 'utf8');
    for (const [before, after] of pinsOf(file)) {
      text = text.replaceAll(before + previous + after, before + release + after);
      if (prerelease) {
        const pin = new RegExp(`${escapeRegExp(before)}${prerelease}${escapeRegExp(after)}`, 'g');
        text = text.replace(pin, () => before + release + after);
      }
    }
    changed.set(file, text);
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
  return changed;
}

// rewriteHomepage returns the homepage text with the install snippet moved
// from previous, the release the latest minor documents, to release.
function rewriteHomepage(root, previous, release) {
  const homepage = path.join(root, HOMEPAGE);
  if (!fs.readFileSync(homepage, 'utf8').includes(`VERSION=\\"${previous}\\"`)) {
    throw new Error(`${HOMEPAGE} does not install ${previous}, the version versions-map documents for the latest minor`);
  }
  return rewritePins(root, [homepage], () => HOMEPAGE_PINS, previous, release);
}

function writeChanged(changed) {
  for (const [file, text] of changed) {
    if (!fs.existsSync(file) || text !== fs.readFileSync(file, 'utf8')) {
      fs.writeFileSync(file, text);
    }
  }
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
  const version = minorOf(release);
  const { versions, map } = readVersions(root);
  const previous = map.get(version);
  if (!versions.includes(version) || !RELEASE.test(previous || '') || patchOf(previous) >= patchOf(release)) {
    return '';
  }

  const docs = path.join(root, 'versioned_docs', `version-${version}`);
  const changed = latestMinor(versions) === version ? rewriteHomepage(root, previous, release) : new Map();
  for (const [file, text] of rewritePins(root, walk(docs), docsPins(docs), previous, release)) {
    changed.set(file, text);
  }

  writeChanged(changed);
  const mapFile = path.join(root, 'versions-map');
  const lines = fs.readFileSync(mapFile, 'utf8').split('\n');
  fs.writeFileSync(
    mapFile,
    lines.map((line) => (line.trim().split(/\s+/)[0] === version ? `${version} ${release}` : line)).join('\n'),
  );
  return previous;
}

// addMinor adds the docs of minor version X.Y for release X.Y.Z, as the newest
// version. It promotes X.Y-preview when there is one, and otherwise copies the
// docs of the latest minor. It returns the release the source docs pinned, or
// an empty string, changing nothing, when X.Y is not newer than every
// documented minor. Like bumpPatch, it throws before writing anything when a
// pinned version is left in an unexpected place, or the files it needs to
// read or create are missing or already there.
function addMinor(root, release) {
  if (!RELEASE.test(release)) {
    throw new Error(`unexpected release ${JSON.stringify(release)}`);
  }
  const version = minorOf(release);
  const { versions, map } = readVersions(root);
  const latest = latestMinor(versions);
  if (!latest || compareMinors(version, latest) <= 0) {
    return '';
  }

  const docsOf = (v) => path.join(root, 'versioned_docs', `version-${v}`);
  const sidebarOf = (v) => path.join(root, 'versioned_sidebars', `version-${v}-sidebars.json`);
  const preview = `${version}-preview`;
  const stray = versions.find((v) => v !== preview && v.startsWith(`${version}.`) && v.endsWith('-preview'));
  if (stray) {
    throw new Error(`rename the preview ${stray} to ${preview} before adding ${version}`);
  }
  const from = versions.includes(preview) ? preview : latest;
  const previous = map.get(from);
  if (!previous) {
    throw new Error(`${from} is missing from versions-map`);
  }
  for (const file of [docsOf(from), sidebarOf(from)]) {
    if (!fs.existsSync(file)) {
      throw new Error(`${path.relative(root, file)} is missing`);
    }
  }
  for (const file of [docsOf(version), sidebarOf(version)]) {
    if (fs.existsSync(file)) {
      throw new Error(`${path.relative(root, file)} already exists`);
    }
  }
  const homepage = rewriteHomepage(root, map.get(latest), release);
  // A preview may pin a prerelease other than the one versions-map names.
  const changed = rewritePins(root, walk(docsOf(from)), docsPins(docsOf(from)), previous, release, version);

  if (from === preview) {
    fs.renameSync(docsOf(preview), docsOf(version));
    fs.renameSync(sidebarOf(preview), sidebarOf(version));
  } else {
    fs.cpSync(docsOf(latest), docsOf(version), { recursive: true });
    fs.copyFileSync(sidebarOf(latest), sidebarOf(version));
  }
  writeChanged(
    new Map([...changed].map(([file, text]) => [path.join(docsOf(version), path.relative(docsOf(from), file)), text])),
  );
  writeChanged(homepage);

  const versionsFile = path.join(root, 'versions.json');
  fs.writeFileSync(versionsFile, `${JSON.stringify([version, ...versions.filter((v) => v !== preview)], null, 2)}\n`);
  const mapFile = path.join(root, 'versions-map');
  const lines = fs.readFileSync(mapFile, 'utf8').split('\n');
  if (from === preview) {
    fs.writeFileSync(
      mapFile,
      lines.map((line) => (line.trim().split(/\s+/)[0] === preview ? `${version} ${release}` : line)).join('\n'),
    );
  } else {
    // Appended, as the map lists versions oldest first.
    lines.splice(lines[lines.length - 1] === '' ? lines.length - 1 : lines.length, 0, `${version} ${release}`);
    fs.writeFileSync(mapFile, lines.join('\n'));
  }
  return previous;
}

// olderMentions lists the lines of version's docs, outside the command
// reference, that name a release of minor other than release and are not
// history lines. For a new minor version, copied from minor, it also lists
// lines that name minor itself after "v" or "ORAS CLI ", such as
// "experimental in ORAS CLI v1.4", history or not. None of these fail the
// update. They are for a person to check, such as a pin that had already
// fallen behind versions-map.
function olderMentions(root, version, minor, release) {
  const escaped = minor.replace('.', '\\.');
  const full = new RegExp(`(?<![\\d.])${escaped}\\.\\d+(?:-[0-9A-Za-z.]+)?(?!\\d)`, 'g');
  const bare = new RegExp(`(?:\\bv|ORAS CLI )${escaped}(?!\\.?\\d)`);
  const lines = [];
  for (const file of walk(path.join(root, 'versioned_docs', `version-${version}`))) {
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const stale = (line.match(full) || []).some((found) => found !== release && !isHistory(line, found));
        if (stale || (minor !== version && bare.test(line))) {
          lines.push(`${path.relative(root, file)}:${i + 1}: ${line}`);
        }
      });
  }
  return lines;
}

if (require.main === module) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'plan') {
    console.log(JSON.stringify(planReleases(process.cwd(), rest)));
  } else if (command === 'mentions') {
    const [version, minor, release] = rest;
    for (const line of olderMentions(process.cwd(), version, minor, release)) {
      console.log(line);
    }
  } else if (!RELEASE.test(command || '')) {
    throw new Error(`unexpected release ${JSON.stringify(command)}`);
  } else if (readVersions(process.cwd()).versions.includes(minorOf(command))) {
    console.log(bumpPatch(process.cwd(), command));
  } else {
    console.log(addMinor(process.cwd(), command));
  }
}

module.exports = { addMinor, bumpPatch, olderMentions, planPatches, planReleases };
