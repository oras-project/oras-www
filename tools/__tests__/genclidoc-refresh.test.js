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
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.resolve(__dirname, '..', 'genclidoc', 'refresh.sh');
const temporaryDirectories = [];
const originalPage = 'original page\n';

// Stands in for the go command. `go get` records the release it was asked for
// and can fail; `go run` writes pages that name that release and can fail.
const fakeGo = `#!/usr/bin/env bash
case "$1 $2" in
  "mod init"|"mod tidy") exit 0 ;;
esac
if [[ "$1" == get ]]; then
  release="\${2#oras.land/oras@v}"
  printf '%s\\n' "$release" >> "$FAKE_GO_LOG"
  for failing in $FAKE_FAILING_GETS; do
    if [[ "$release" == "$failing" ]]; then
      echo "go: oras.land/oras@v$release: unknown revision" >&2
      exit 1
    fi
  done
  printf '%s' "$release" > .release
  exit 0
fi
if [[ "$1" == run ]]; then
  release=$(cat .release)
  for broken in $FAKE_FAILING_RUNS; do
    [[ "$release" == "$broken" ]] && exit 1
  done
  for empty in $FAKE_EMPTY_RUNS; do
    [[ "$release" == "$empty" ]] && exit 0
  done
  printf 'generated from %s\\n' "$release" > "$4/use_oras_cli.mdx"
  printf 'generated from %s\\n' "$release" > "$4/oras_version.mdx"
  exit 0
fi
exit 2
`;

function commandsDirectory(root, version) {
  return path.join(root, 'versioned_docs', `version-${version}`, 'commands');
}

function page(root, version, name) {
  return readFileSync(path.join(commandsDirectory(root, version), name), 'utf8');
}

function runRefresh({
  versions = ['1.3', '1.2'],
  versionsMap = '1.2 1.2.2\n1.3 1.3.5\n',
  args = [],
  failingGets = [],
  failingRuns = [],
  emptyRuns = [],
} = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'oras-www-genclidoc-'));
  temporaryDirectories.push(root);

  mkdirSync(path.join(root, 'tools', 'genclidoc'), { recursive: true });
  copyFileSync(script, path.join(root, 'tools', 'genclidoc', 'refresh.sh'));
  const binDirectory = path.join(root, 'bin');
  mkdirSync(binDirectory);
  writeFileSync(path.join(binDirectory, 'go'), fakeGo);
  chmodSync(path.join(binDirectory, 'go'), 0o755);

  writeFileSync(path.join(root, 'versions.json'), `${JSON.stringify(versions, null, 2)}\n`);
  writeFileSync(path.join(root, 'versions-map'), versionsMap);
  for (const version of versions) {
    mkdirSync(commandsDirectory(root, version), { recursive: true });
    writeFileSync(path.join(commandsDirectory(root, version), 'use_oras_cli.mdx'), originalPage);
    writeFileSync(path.join(commandsDirectory(root, version), 'oras_removed.mdx'), originalPage);
    writeFileSync(path.join(commandsDirectory(root, version), '_category_.json'), '{}');
  }

  const goLog = path.join(root, 'go.log');
  writeFileSync(goLog, '');
  const result = spawnSync('bash', ['./tools/genclidoc/refresh.sh', ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      FAKE_GO_LOG: goLog,
      FAKE_FAILING_GETS: failingGets.join(' '),
      FAKE_FAILING_RUNS: failingRuns.join(' '),
      FAKE_EMPTY_RUNS: emptyRuns.join(' '),
      PATH: `${binDirectory}:/usr/bin:/bin`,
    },
  });

  return {
    releases: readFileSync(goLog, 'utf8').split('\n').filter(Boolean),
    result,
    root,
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('tools/genclidoc/refresh.sh', () => {
  it('generates the docs of every version from its own release', () => {
    const { releases, result, root } = runRefresh();

    expect(result.status).toBe(0);
    expect(releases).toEqual(['1.3.5', '1.2.2']);
    for (const [version, release] of [['1.3', '1.3.5'], ['1.2', '1.2.2']]) {
      expect(page(root, version, 'use_oras_cli.mdx')).toBe(`generated from ${release}\n`);
      expect(page(root, version, 'oras_version.mdx')).toBe(`generated from ${release}\n`);
      expect(existsSync(path.join(commandsDirectory(root, version), 'oras_removed.mdx'))).toBe(false);
      expect(page(root, version, '_category_.json')).toBe('{}');
    }
  });

  it('regenerates only the versions given as arguments', () => {
    const { releases, result, root } = runRefresh({ args: ['1.2'] });

    expect(result.status).toBe(0);
    expect(releases).toEqual(['1.2.2']);
    expect(page(root, '1.2', 'use_oras_cli.mdx')).toBe('generated from 1.2.2\n');
    expect(page(root, '1.3', 'use_oras_cli.mdx')).toBe(originalPage);
  });

  it('stops without touching the docs when a release cannot be fetched, and says why', () => {
    const { releases, result, root } = runRefresh({ failingGets: ['1.3.5'] });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('oras.land/oras@v1.3.5: unknown revision');
    expect(releases).toEqual(['1.3.5']);
    expect(page(root, '1.3', 'use_oras_cli.mdx')).toBe(originalPage);
    expect(page(root, '1.3', 'oras_removed.mdx')).toBe(originalPage);
  });

  it('does not touch a later version that fails to generate', () => {
    const { result, root } = runRefresh({ failingRuns: ['1.2.2'] });

    expect(result.status).not.toBe(0);
    expect(page(root, '1.3', 'use_oras_cli.mdx')).toBe('generated from 1.3.5\n');
    expect(page(root, '1.2', 'use_oras_cli.mdx')).toBe(originalPage);
    expect(page(root, '1.2', 'oras_removed.mdx')).toBe(originalPage);
  });

  it('keeps the pages when genclidoc writes none', () => {
    const { result, root } = runRefresh({ emptyRuns: ['1.3.5'] });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('genclidoc wrote no pages for 1.3');
    expect(page(root, '1.3', 'use_oras_cli.mdx')).toBe(originalPage);
  });

  it('stops when a version is missing from versions-map', () => {
    const { releases, result, root } = runRefresh({ versionsMap: '1.2 1.2.2\n' });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Version 1.3 missing from versions-map file');
    expect(releases).toEqual([]);
    expect(page(root, '1.3', 'use_oras_cli.mdx')).toBe(originalPage);
  });

  it('does not resolve a version through an entry it is only a prefix of', () => {
    const { releases, result } = runRefresh({
      versions: ['1.1'],
      versionsMap: '1.10 1.10.0\n1.1-preview 1.1.0-beta.1\n',
    });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Version 1.1 missing from versions-map file');
    expect(releases).toEqual([]);
  });

  it('picks the exact entry when other versions share its prefix', () => {
    const { releases, result } = runRefresh({
      versions: ['1.1'],
      versionsMap: '1.10 1.10.0\n1.1 1.1.0\n',
    });

    expect(result.status).toBe(0);
    expect(releases).toEqual(['1.1.0']);
  });
});
