/**
 * @jest-environment node
 *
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

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { retireVersions } from '../retire-versions';

const script = path.resolve(__dirname, '..', 'retire-versions.js');
const temporaryDirectories = [];

// Like the real netlify.toml: CRLF line endings, no newline at the end.
const netlify = [
  '[build]',
  '  publish = "build"',
  '',
  '[[redirects]]',
  '  from = "/docs/1.1/*"',
  '  to = "/docs/:splat"',
  '  status = 301',
].join('\r\n');

function redirect(version) {
  return `\r\n\r\n[[redirects]]\r\n  from = "/docs/${version}/*"\r\n  to = "/docs/:splat"\r\n  status = 301`;
}

function docsDirectory(root, version) {
  return path.join(root, 'versioned_docs', `version-${version}`);
}

function sidebarFile(root, version) {
  return path.join(root, 'versioned_sidebars', `version-${version}-sidebars.json`);
}

function makeSite(versions, versionsMap = versions.map((version) => `${version} ${version}.0\n`).join('')) {
  const root = mkdtempSync(path.join(tmpdir(), 'oras-www-retire-'));
  temporaryDirectories.push(root);

  writeFileSync(path.join(root, 'versions.json'), `${JSON.stringify(versions, null, 2)}\n`);
  writeFileSync(path.join(root, 'versions-map'), versionsMap);
  writeFileSync(path.join(root, 'netlify.toml'), netlify);
  mkdirSync(path.join(root, 'versioned_sidebars'));
  for (const version of versions) {
    mkdirSync(docsDirectory(root, version), { recursive: true });
    writeFileSync(path.join(docsDirectory(root, version), 'index.mdx'), version);
    writeFileSync(sidebarFile(root, version), '{}');
  }
  return root;
}

function read(root, filename) {
  return readFileSync(path.join(root, filename), 'utf8');
}

function snapshot(root) {
  return {
    versions: read(root, 'versions.json'),
    versionsMap: read(root, 'versions-map'),
    netlify: read(root, 'netlify.toml'),
    docs: readdirSync(path.join(root, 'versioned_docs')),
    sidebars: readdirSync(path.join(root, 'versioned_sidebars')),
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('retire-versions', () => {
  test('changes nothing with three versions', () => {
    const root = makeSite(['1.4', '1.3', '1.2']);
    const before = snapshot(root);

    expect(retireVersions(root)).toEqual([]);
    expect(snapshot(root)).toEqual(before);
  });

  test('retires the oldest of four versions from every file and folder', () => {
    const root = makeSite(['1.5', '1.4', '1.3', '1.2']);

    expect(retireVersions(root)).toEqual(['1.2']);
    expect(read(root, 'versions.json')).toBe('[\n  "1.5",\n  "1.4",\n  "1.3"\n]\n');
    expect(read(root, 'versions-map')).toBe('1.5 1.5.0\n1.4 1.4.0\n1.3 1.3.0\n');
    expect(existsSync(docsDirectory(root, '1.2'))).toBe(false);
    expect(existsSync(sidebarFile(root, '1.2'))).toBe(false);
    expect(existsSync(docsDirectory(root, '1.3'))).toBe(true);
    expect(existsSync(sidebarFile(root, '1.3'))).toBe(true);
    expect(read(root, 'netlify.toml')).toBe(netlify + redirect('1.2'));
  });

  test('sorts by version, not by position or as text', () => {
    const root = makeSite(['1.7', '1.10', '1.9', '1.8']);

    expect(retireVersions(root)).toEqual(['1.7']);
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.10', '1.9', '1.8']);
  });

  test('matches a versions-map line by the whole version', () => {
    const root = makeSite(['1.12', '1.11', '1.10', '1.1']);

    expect(retireVersions(root)).toEqual(['1.1']);
    expect(read(root, 'versions-map')).toBe('1.12 1.12.0\n1.11 1.11.0\n1.10 1.10.0\n');
  });

  test('removes a versions-map line separated by other whitespace', () => {
    const root = makeSite(['1.5', '1.4', '1.3', '1.2'], '1.2\t1.2.3\n1.3  1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');

    expect(retireVersions(root)).toEqual(['1.2']);
    expect(read(root, 'versions-map')).toBe('1.3  1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');
  });

  test('changes nothing when a file is missing', () => {
    const root = makeSite(['1.5', '1.4', '1.3', '1.2']);
    rmSync(path.join(root, 'netlify.toml'));
    const before = {
      versions: read(root, 'versions.json'),
      versionsMap: read(root, 'versions-map'),
      docs: readdirSync(path.join(root, 'versioned_docs')),
    };

    expect(() => retireVersions(root)).toThrow('netlify.toml');
    expect({
      versions: read(root, 'versions.json'),
      versionsMap: read(root, 'versions-map'),
      docs: readdirSync(path.join(root, 'versioned_docs')),
    }).toEqual(before);
  });

  test('ignores preview versions', () => {
    const released = makeSite(['1.4', '1.3', '1.2', '1.4-preview']);
    const before = snapshot(released);
    expect(retireVersions(released)).toEqual([]);
    expect(snapshot(released)).toEqual(before);

    const root = makeSite(['1.5', '1.4', '1.3', '1.2', '1.6-preview']);
    expect(retireVersions(root)).toEqual(['1.2']);
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.5', '1.4', '1.3', '1.6-preview']);
    expect(existsSync(docsDirectory(root, '1.6-preview'))).toBe(true);
  });

  test('retires several versions in one run, and a rerun changes nothing', () => {
    const root = makeSite(['1.6', '1.5', '1.4', '1.3', '1.2']);

    expect(retireVersions(root)).toEqual(['1.2', '1.3']);
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.6', '1.5', '1.4']);
    expect(read(root, 'netlify.toml')).toBe(netlify + redirect('1.2') + redirect('1.3'));

    const after = snapshot(root);
    expect(retireVersions(root)).toEqual([]);
    expect(snapshot(root)).toEqual(after);
  });

  test('does not add a redirect that already exists', () => {
    const root = makeSite(['1.4', '1.3', '1.2', '1.1']);

    expect(retireVersions(root)).toEqual(['1.1']);
    expect(read(root, 'netlify.toml')).toBe(netlify);
  });

  test('keeps a newline at the end of netlify.toml', () => {
    const root = makeSite(['1.5', '1.4', '1.3', '1.2']);
    writeFileSync(path.join(root, 'netlify.toml'), `${netlify}\r\n`);

    retireVersions(root);
    expect(read(root, 'netlify.toml')).toBe(`${netlify}${redirect('1.2')}\r\n`);
  });

  test('copes with a version missing from versions-map and folders already gone', () => {
    const root = makeSite(['1.5', '1.4', '1.3', '1.2'], '1.3 1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');
    rmSync(docsDirectory(root, '1.2'), { recursive: true });
    rmSync(sidebarFile(root, '1.2'));

    expect(retireVersions(root)).toEqual(['1.2']);
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.5', '1.4', '1.3']);
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');
  });

  test('rejects a version that is not major.minor, before changing anything', () => {
    const root = makeSite(['1.5', '1.4', '1.3', '1.2']);
    writeFileSync(path.join(root, 'versions.json'), JSON.stringify(['1.5', '1.4', '1.3', '1.2', '1.1.0']));
    const before = snapshot(root);

    expect(() => retireVersions(root)).toThrow('unexpected version "1.1.0" in versions.json');
    expect(snapshot(root)).toEqual(before);
  });

  test('prints the retired versions, oldest first', () => {
    const root = makeSite(['1.6', '1.5', '1.4', '1.3', '1.2']);

    const result = spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('1.2 1.3\n');

    const rerun = spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
    expect(rerun.status).toBe(0);
    expect(rerun.stdout).toBe('\n');
  });
});
