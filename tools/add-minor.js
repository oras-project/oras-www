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

// Adds the docs for a new ORAS CLI minor release. The command reference is
// regenerated separately, with tools/genclidoc/refresh.sh.
//
// Usage:
//   node tools/add-minor.js plan <tag>...  prints, as a JSON array, the newest
//                                          vX.Y.0 whose minor is not documented
//                                          and is newer than every documented
//                                          minor. A minor that was published
//                                          only as X.Y.1 is left out, and so
//                                          is an older minor, so a skipped
//                                          minor is not backfilled.
//   node tools/add-minor.js <X.Y.0> <samples>
//                                          copies the latest docs, or promotes
//                                          X.Y-preview, bumps the pinned
//                                          versions, updates the sample output,
//                                          and prints {"source","leftovers"}.
//                                          Prints an empty line when there is
//                                          nothing to do. <samples> is the
//                                          output of
//                                          tools/release-samples.sh <X.Y.0>
//
// `leftovers` are lines in the new docs that still name the previous minor
// (and, when a preview was promoted, the preview release). A person decides
// which of those still belong. Run it from the repository root.

const fs = require('node:fs');
const path = require('node:path');

const { HOMEPAGE, readVersions, rewritePins, walk } = require('./bump-patch');

const MINOR_RELEASE = /^(\d+)\.(\d+)\.0$/;

function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

function latestReleased(versions) {
  const released = versions.filter((version) => !version.endsWith('-preview'));
  for (const version of released) {
    if (!/^\d+\.\d+$/.test(version)) {
      throw new Error(`unexpected version ${JSON.stringify(version)} in versions.json`);
    }
  }
  if (released.length === 0) {
    throw new Error('versions.json has no released version to copy');
  }
  return released.reduce((best, version) => (compareVersions(version, best) > 0 ? version : best));
}

// planMinor returns at most one release, the newest eligible vX.Y.0.
function planMinor(root, tags) {
  const { versions } = readVersions(root);
  const latest = latestReleased(versions);
  const candidates = [];
  for (const tag of tags) {
    if (!/^v\d+\.\d+\.0$/.test(tag)) {
      continue;
    }
    const release = tag.slice(1);
    const minor = release.split('.').slice(0, 2).join('.');
    if (versions.includes(minor) || compareVersions(minor, latest) <= 0) {
      continue;
    }
    candidates.push(release);
  }
  if (candidates.length === 0) {
    return [];
  }
  return [candidates.reduce((best, release) => (compareVersions(release, best) > 0 ? release : best))];
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Lines that still name an older version. `versions` are matched as
// v<version>, so 1.4 also matches v1.4.0 and does not match v1.40.
function linesNaming(root, docs, versions) {
  const matchers = versions.map((version) => new RegExp(`(?<![\\w.])v${escapeRegExp(version)}(?!\\d)`));
  const found = [];
  for (const file of walk(docs)) {
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (matchers.some((matcher) => matcher.test(line))) {
          found.push(`${path.relative(root, file)}:${i + 1}: ${line}`);
        }
      });
  }
  return found;
}

function updatedMap(raw, minor, release, removeKey) {
  const lines = raw.split('\n');
  let replaced = false;
  const next = lines.map((line) => {
    const key = line.trim().split(/\s+/)[0];
    if (!replaced && key && (key === minor || key === removeKey)) {
      replaced = true;
      return `${minor} ${release}`;
    }
    return line;
  });
  if (!replaced) {
    if (next.length > 0 && next[next.length - 1] === '') {
      next.splice(next.length - 1, 0, `${minor} ${release}`);
    } else {
      next.push(`${minor} ${release}`);
    }
  }
  return next.join('\n');
}

// addMinor copies the latest documented minor to X.Y, or promotes X.Y-preview
// when that version exists. It returns null, and changes nothing, when X.Y is
// already documented or is not newer than every documented minor. It throws,
// before writing, when a pinned version or the sample output cannot be
// rewritten.
function addMinor(root, release, samples) {
  if (!MINOR_RELEASE.test(release)) {
    throw new Error(`unexpected release ${JSON.stringify(release)}`);
  }
  const minor = release.split('.').slice(0, 2).join('.');
  const { versions, map } = readVersions(root);
  const latest = latestReleased(versions);
  if (versions.includes(minor) || compareVersions(minor, latest) <= 0) {
    return null;
  }

  const preview = `${minor}-preview`;
  const promoting = versions.includes(preview);
  const source = promoting ? preview : latest;
  const latestExact = map.get(latest);
  const sourceExact = map.get(source);
  if (!/^\d+\.\d+\.\d+$/.test(latestExact || '')) {
    throw new Error(`versions-map has no X.Y.Z release for ${latest}`);
  }
  if (!sourceExact) {
    throw new Error(`versions-map has no release for ${source}`);
  }

  const sourceDocs = path.join(root, 'versioned_docs', `version-${source}`);
  const sourceSidebar = path.join(root, 'versioned_sidebars', `version-${source}-sidebars.json`);
  const homepage = path.join(root, HOMEPAGE);
  for (const file of [sourceDocs, sourceSidebar, homepage]) {
    if (!fs.existsSync(file)) {
      throw new Error(`missing ${path.relative(root, file) || file}`);
    }
  }
  const destDocs = path.join(root, 'versioned_docs', `version-${minor}`);
  const destSidebar = path.join(root, 'versioned_sidebars', `version-${minor}-sidebars.json`);
  if (fs.existsSync(destDocs) || fs.existsSync(destSidebar)) {
    throw new Error(`docs for ${minor} already exist`);
  }

  // Checked here, against the source tree, so a failure copies nothing.
  // Pages copied for a preview still name the latest GA release. A pin that
  // was edited to the preview's own release is moved too. The homepage
  // installs the GA release either way.
  const changed = rewritePins(sourceDocs, latestExact, release, {
    homepage,
    homepageFrom: latestExact,
    extraFrom: promoting ? [sourceExact] : [],
    root,
    samples,
    versionLabel: latest,
  });

  const versionsFile = path.join(root, 'versions.json');
  const mapFile = path.join(root, 'versions-map');
  const originalHomepage = fs.readFileSync(homepage, 'utf8');
  const originalVersions = fs.readFileSync(versionsFile, 'utf8');
  const originalMap = fs.readFileSync(mapFile, 'utf8');

  try {
    fs.cpSync(sourceDocs, destDocs, { recursive: true });
    fs.copyFileSync(sourceSidebar, destSidebar);
    for (const [file, text] of changed) {
      const target = file === homepage ? homepage : path.join(destDocs, path.relative(sourceDocs, file));
      if (text !== fs.readFileSync(target, 'utf8')) {
        fs.writeFileSync(target, text);
      }
    }
    const nextVersions = [minor, ...versions.filter((version) => version !== preview)];
    fs.writeFileSync(versionsFile, `${JSON.stringify(nextVersions, null, 2)}\n`);
    fs.writeFileSync(mapFile, updatedMap(originalMap, minor, release, promoting ? preview : null));
  } catch (error) {
    fs.rmSync(destDocs, { recursive: true, force: true });
    fs.rmSync(destSidebar, { force: true });
    fs.writeFileSync(homepage, originalHomepage);
    fs.writeFileSync(versionsFile, originalVersions);
    fs.writeFileSync(mapFile, originalMap);
    throw error;
  }
  if (promoting) {
    fs.rmSync(sourceDocs, { recursive: true, force: true });
    fs.rmSync(sourceSidebar, { force: true });
  }

  const needles = [latest];
  if (promoting) {
    needles.push(sourceExact);
  }
  return { source, leftovers: linesNaming(root, destDocs, needles) };
}

if (require.main === module) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'plan') {
    console.log(JSON.stringify(planMinor(process.cwd(), rest)));
  } else {
    const result = addMinor(process.cwd(), command, JSON.parse(rest[0] || '{}'));
    console.log(result ? JSON.stringify(result) : '');
  }
}

module.exports = { addMinor, planMinor };
