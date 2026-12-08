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

// Removes the docs of every ORAS CLI minor version older than the newest
// SUPPORTED_VERSIONS, and redirects their URLs to the latest docs.
// `-preview` versions are left alone and don't count.
//
// Usage: node tools/retire-versions.js [site root]
//
// Prints the retired versions, oldest first, separated by spaces. Prints an
// empty line, and changes nothing, when there is nothing to retire.

const fs = require('node:fs');
const path = require('node:path');

const SUPPORTED_VERSIONS = 3;

function compareVersions(a, b) {
  const [aMajor, aMinor] = a.split('.').map(Number);
  const [bMajor, bMinor] = b.split('.').map(Number);
  return aMajor - bMajor || aMinor - bMinor;
}

function retireVersions(root) {
  const versionsFile = path.join(root, 'versions.json');
  const versions = JSON.parse(fs.readFileSync(versionsFile, 'utf8'));
  const released = versions.filter((version) => !version.endsWith('-preview'));
  for (const version of released) {
    if (!/^\d+\.\d+$/.test(version)) {
      throw new Error(`unexpected version ${JSON.stringify(version)} in versions.json`);
    }
  }

  const retired = released.sort(compareVersions).slice(0, -SUPPORTED_VERSIONS);
  if (retired.length === 0) {
    return [];
  }

  // Read everything before writing anything, so a missing file changes nothing.
  const mapFile = path.join(root, 'versions-map');
  const map = fs.readFileSync(mapFile, 'utf8').split('\n');
  const netlifyFile = path.join(root, 'netlify.toml');
  let netlify = fs.readFileSync(netlifyFile, 'utf8');

  // netlify.toml uses CRLF line endings. Insert text rather than rewriting it
  // with a TOML library, so the rest of the file is left exactly as it is.
  for (const version of retired) {
    const from = `from = "/docs/${version}/*"`;
    if (!netlify.includes(from)) {
      const end = netlify.match(/(\r\n)*$/)[0];
      netlify = `${netlify.slice(0, netlify.length - end.length)}\r\n\r\n[[redirects]]\r\n  ${from}\r\n  to = "/docs/:splat"\r\n  status = 301${end}`;
    }
  }

  const kept = versions.filter((version) => !retired.includes(version));
  fs.writeFileSync(versionsFile, `${JSON.stringify(kept, null, 2)}\n`);
  // Like tools/genclidoc/refresh.sh, which reads the version with awk's $1.
  fs.writeFileSync(mapFile, map.filter((line) => !retired.includes(line.trim().split(/\s+/)[0])).join('\n'));
  fs.writeFileSync(netlifyFile, netlify);
  for (const version of retired) {
    fs.rmSync(path.join(root, 'versioned_docs', `version-${version}`), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'versioned_sidebars', `version-${version}-sidebars.json`), { force: true });
  }

  return retired;
}

if (require.main === module) {
  console.log(retireVersions(process.argv[2] || path.join(__dirname, '..')).join(' '));
}

module.exports = { retireVersions };
