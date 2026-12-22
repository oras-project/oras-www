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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { addMinor, planMinor } from '../add-minor';

const script = path.resolve(__dirname, '..', 'add-minor.js');
const temporaryDirectories = [];

function installation(v, goMinimum = '1.26.7', goVersion = 'go1.26.11', gitCommit = 'c'.repeat(40)) {
  return [
    `This guide demonstrates the installation steps of ORAS CLI \`v${v}\` on different platforms.`,
    `VERSION="${v}"`,
    `winget install oras --version ${v}`,
    `set "VERSION=${v}"`,
    `If you have [Go](https://go.dev/) ${goMinimum} or later installed, you can install ORAS CLI using \`go install\`:`,
    `go install oras.land/oras/cmd/oras@v${v}`,
    `docker run -it --rm -v $(pwd):/workspace ghcr.io/oras-project/oras:v${v} help`,
    `alias doras='docker run -it --rm -v $(pwd):/workspace ghcr.io/oras-project/oras:v${v}'`,
    `      version: ${v}`,
    `Version:        ${v}`,
    `Go version:     ${goVersion}`,
    `Git commit:     ${gitCommit}`,
    '',
  ].join('\n');
}

// What tools/release-samples.sh prints for the new release, and how the page
// shows it. The day of the month is padded with a space, as gpg does.
const samples = { digest: `sha256:${'b'.repeat(64)}`, signedAt: 1796269496, keyID: 'F44418110791EF37', goMinimum: '1.27.4', goVersion: 'go1.28', gitCommit: 'd'.repeat(40) };
const updated = ['Thu Dec  3 03:44:56 2026 UTC', samples.digest];
const updatedGo = [samples.goMinimum, samples.goVersion, samples.gitCommit];

function verifying(v, signed = 'Tue Nov 17 14:47:11 2026 UTC', digest = `sha256:${'a'.repeat(64)}`) {
  return [
    `The following steps use \`v${v}\` on \`linux_amd64\` as an example. Replace the`,
    `$ gpg --verify oras_${v}_checksums.txt.asc oras_${v}_checksums.txt`,
    `gpg: Signature made ${signed}`,
    'gpg:                using EDDSA key C6FC42F0DE84A345FAADB742F44418110791EF37',
    `oras_${v}_linux_amd64.tar.gz: OK`,
    `$ gh attestation verify oras_${v}_linux_amd64.tar.gz --repo oras-project/oras`,
    `Loaded digest ${digest} for file://oras_${v}_linux_amd64.tar.gz`,
    `  - Build workflow:. .github/workflows/release-github.yml@refs/tags/v${v}`,
    `\`--source-ref refs/tags/v${v}\`. The command fails if the file was built from`,
    '$ gpg --verify oras_1.3.0_checksums.txt.asc oras_1.3.0_checksums.txt',
    'gpg: Signature made Mon Sep  8 04:49:30 2025 UTC',
    'gpg:                using ECDSA key 3E94D52AFA465877CAEA79F1E8052EA17ECB9A6C',
    '',
  ].join('\n');
}

const history = (v) =>
  [
    `Starting with v${v}, ORAS can read the same files.`,
    `- [ORAS CLI](../installation.mdx) v${v} or later.`,
    `In ORAS CLI v${v}, \`$HOME/.config/containers/registries.conf\` is an exception.`,
    '',
  ].join('\n');

const jsx = (v) => `content: 'VERSION=\\"${v}\\"\\ncurl -fLO ...'\n`;

function makeSite({ versions = ['1.4', '1.3'], map = '1.3 1.3.6\n1.4 1.4.0\n' } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'oras-www-minor-'));
  temporaryDirectories.push(root);
  writeFileSync(path.join(root, 'versions.json'), `${JSON.stringify(versions, null, 2)}\n`);
  writeFileSync(path.join(root, 'versions-map'), map);
  mkdirSync(path.join(root, 'versioned_sidebars'), { recursive: true });
  const exacts = new Map(map.trim().split('\n').map((line) => line.split(' ')));
  for (const [version, exact] of exacts) {
    const docs = path.join(root, 'versioned_docs', `version-${version}`);
    mkdirSync(path.join(docs, 'how_to_guides'), { recursive: true });
    mkdirSync(path.join(docs, 'commands'), { recursive: true });
    mkdirSync(path.join(docs, 'static'), { recursive: true });
    writeFileSync(path.join(docs, 'installation.mdx'), installation(exact));
    writeFileSync(path.join(docs, 'how_to_guides', 'verifying_binaries.mdx'), verifying(exact));
    writeFileSync(path.join(docs, 'how_to_guides', 'go_script.mdx'), `go mod edit --require oras.land/oras@v${exact}\n`);
    writeFileSync(path.join(docs, 'how_to_guides', 'registry_connections.mdx'), `   "User-Agent": "oras/${exact}"\n`);
    writeFileSync(
      path.join(docs, 'how_to_guides', 'containers_config.mdx'),
      `Support is experimental in ORAS CLI v${version.split('-')[0]}.\n${history(exact)}`,
    );
    writeFileSync(path.join(docs, 'commands', 'oras_version.mdx'), `generated for ${exact}\n`);
    writeFileSync(path.join(docs, 'static', 'keep.txt'), `${version} asset\n`);
    writeFileSync(path.join(root, 'versioned_sidebars', `version-${version}-sidebars.json`), `{"version":${JSON.stringify(version)}}\n`);
  }
  mkdirSync(path.join(root, 'src', 'components', 'ORAS_CLI'), { recursive: true });
  const latest = versions.find((version) => !version.endsWith('-preview'));
  writeFileSync(path.join(root, 'src', 'components', 'ORAS_CLI', 'index.jsx'), jsx(exacts.get(latest)));
  return root;
}

function read(root, ...parts) {
  return readFileSync(path.join(root, ...parts), 'utf8');
}

function docs(root, version, file) {
  return read(root, 'versioned_docs', `version-${version}`, file);
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('planMinor', () => {
  it('picks only the newest undocumented X.Y.0 that is newer than the documented minors', () => {
    const root = makeSite();
    const tags = ['v1.5.0-rc.1', 'v1.5.1', 'v1.4.0', 'v1.3.0', 'v1.2.0', 'v1.5.0', 'v1.6.0', 'v1.9.0', 'v1.10.0'];

    expect(planMinor(root, tags)).toEqual(['1.10.0']);
  });

  it('ignores prereleases, patch-only minors, and older minors', () => {
    const root = makeSite();

    expect(planMinor(root, ['v1.5.0-rc.1', 'v1.5.0-beta.1', 'v1.5.1', 'v1.3.0', 'v1.4.0', 'not-a-tag'])).toEqual([]);
    expect(planMinor(root, ['v1.5.0'])).toEqual(['1.5.0']);
  });

  it('selects a preview minor so the workflow can promote it', () => {
    const root = makeSite({ versions: ['1.5-preview', '1.4'], map: '1.4 1.4.0\n1.5-preview 1.5.0-beta.1\n' });

    expect(planMinor(root, ['v1.5.0', 'v1.5.1'])).toEqual(['1.5.0']);
  });
});

describe('addMinor', () => {
  it('copies the latest docs, bumps pins and the homepage, and keeps history lines', () => {
    const root = makeSite();

    const result = addMinor(root, '1.5.0', samples);

    expect(result.source).toBe('1.4');
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.5', '1.4', '1.3']);
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');
    expect(docs(root, '1.5', 'installation.mdx')).toBe(installation('1.5.0', ...updatedGo));
    expect(docs(root, '1.5', 'how_to_guides/verifying_binaries.mdx')).toBe(verifying('1.5.0', ...updated));
    expect(docs(root, '1.5', 'how_to_guides/go_script.mdx')).toBe('go mod edit --require oras.land/oras@v1.5.0\n');
    expect(docs(root, '1.5', 'how_to_guides/registry_connections.mdx')).toBe('   "User-Agent": "oras/1.5.0"\n');
    expect(docs(root, '1.5', 'how_to_guides/containers_config.mdx')).toBe(
      `Support is experimental in ORAS CLI v1.4.\n${history('1.4.0')}`,
    );
    expect(docs(root, '1.5', 'commands/oras_version.mdx')).toBe('generated for 1.4.0\n');
    expect(docs(root, '1.5', 'static/keep.txt')).toBe('1.4 asset\n');
    expect(read(root, 'versioned_sidebars', 'version-1.5-sidebars.json')).toBe('{"version":"1.4"}\n');
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.5.0'));
    expect(docs(root, '1.4', 'installation.mdx')).toBe(installation('1.4.0'));
    expect(docs(root, '1.3', 'installation.mdx')).toBe(installation('1.3.6'));
    expect(result.leftovers).toEqual([
      'versioned_docs/version-1.5/how_to_guides/containers_config.mdx:1: Support is experimental in ORAS CLI v1.4.',
      'versioned_docs/version-1.5/how_to_guides/containers_config.mdx:2: Starting with v1.4.0, ORAS can read the same files.',
      'versioned_docs/version-1.5/how_to_guides/containers_config.mdx:3: - [ORAS CLI](../installation.mdx) v1.4.0 or later.',
      'versioned_docs/version-1.5/how_to_guides/containers_config.mdx:4: In ORAS CLI v1.4.0, `$HOME/.config/containers/registries.conf` is an exception.',
    ]);

    expect(addMinor(root, '1.5.0', samples)).toBeNull();
    expect(docs(root, '1.5', 'installation.mdx')).toBe(installation('1.5.0', ...updatedGo));
  });

  it('promotes a preview whose pages still name the latest GA release', () => {
    const root = makeSite({
      versions: ['1.4', '1.5-preview', '1.3'],
      map: '1.3 1.3.6\n1.4 1.4.0\n1.5-preview 1.5.0-beta.1\n',
    });
    // A preview keeps the GA pins ("nothing else needs to change") except a
    // pin someone edited to the beta, and the regenerated command pages.
    const preview = (...parts) => path.join(root, 'versioned_docs', 'version-1.5-preview', ...parts);
    writeFileSync(preview('installation.mdx'), installation('1.4.0'));
    writeFileSync(preview('how_to_guides', 'verifying_binaries.mdx'), verifying('1.4.0'));
    writeFileSync(preview('how_to_guides', 'registry_connections.mdx'), '   "User-Agent": "oras/1.4.0"\n');
    writeFileSync(preview('how_to_guides', 'go_script.mdx'), 'go mod edit --require oras.land/oras@v1.5.0-beta.1\n');
    const kept = `Support is experimental in ORAS CLI v1.4.\nStarting with v1.5.0-beta.1, the preview read the same files.\n${history('1.4.0')}`;
    writeFileSync(preview('how_to_guides', 'containers_config.mdx'), kept);

    const result = addMinor(root, '1.5.0', samples);

    expect(result.source).toBe('1.5-preview');
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.5', '1.4', '1.3']);
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5-preview'))).toBe(false);
    expect(existsSync(path.join(root, 'versioned_sidebars', 'version-1.5-preview-sidebars.json'))).toBe(false);
    expect(docs(root, '1.5', 'installation.mdx')).toBe(installation('1.5.0', ...updatedGo));
    expect(docs(root, '1.5', 'how_to_guides/verifying_binaries.mdx')).toBe(verifying('1.5.0', ...updated));
    expect(docs(root, '1.5', 'how_to_guides/registry_connections.mdx')).toBe('   "User-Agent": "oras/1.5.0"\n');
    expect(docs(root, '1.5', 'how_to_guides/go_script.mdx')).toBe('go mod edit --require oras.land/oras@v1.5.0\n');
    expect(docs(root, '1.5', 'how_to_guides/containers_config.mdx')).toBe(kept);
    expect(docs(root, '1.5', 'commands/oras_version.mdx')).toBe('generated for 1.5.0-beta.1\n');
    expect(docs(root, '1.5', 'static/keep.txt')).toBe('1.5-preview asset\n');
    expect(read(root, 'versioned_sidebars', 'version-1.5-sidebars.json')).toBe('{"version":"1.5-preview"}\n');
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.5.0'));
    expect(docs(root, '1.4', 'installation.mdx')).toBe(installation('1.4.0'));
    expect(result.leftovers).toEqual(
      expect.arrayContaining([
        expect.stringContaining('experimental in ORAS CLI v1.4.'),
        expect.stringContaining('Starting with v1.4.0, ORAS can read the same files.'),
        expect.stringContaining('Starting with v1.5.0-beta.1'),
      ]),
    );
    expect(result.leftovers.some((line) => line.includes('VERSION="1.4.0"') || line.includes('oras/1.4.0'))).toBe(false);
    expect(result.leftovers.some((line) => line.includes('version-1.4/'))).toBe(false);
  });

  it('fails promotion without changing anything when the GA release is left outside a pin', () => {
    const root = makeSite({
      versions: ['1.4', '1.5-preview', '1.3'],
      map: '1.3 1.3.6\n1.4 1.4.0\n1.5-preview 1.5.0-beta.1\n',
    });
    writeFileSync(
      path.join(root, 'versioned_docs', 'version-1.5-preview', 'how_to_guides', 'new_guide.mdx'),
      'Pull ghcr.io/example/tool:1.4.0 first.\n',
    );
    const before = read(root, 'versions.json') + read(root, 'versions-map');

    expect(() => addMinor(root, '1.5.0', samples)).toThrow('1.4.0 is still in places');
    expect(before).toBe(read(root, 'versions.json') + read(root, 'versions-map'));
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5-preview'))).toBe(true);
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.4.0'));
  });

  it('changes nothing when the minor is already documented or is older', () => {
    const root = makeSite();
    const before = read(root, 'versions.json') + read(root, 'versions-map') + docs(root, '1.4', 'installation.mdx');

    expect(addMinor(root, '1.4.0', samples)).toBeNull();
    expect(addMinor(root, '1.3.0', samples)).toBeNull();
    expect(addMinor(root, '1.2.0', samples)).toBeNull();
    expect(read(root, 'versions.json') + read(root, 'versions-map') + docs(root, '1.4', 'installation.mdx')).toBe(before);
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.2'))).toBe(false);
  });

  it('fails without changing anything when the old version is left in an unexpected place', () => {
    const root = makeSite();
    writeFileSync(
      path.join(root, 'versioned_docs', 'version-1.4', 'how_to_guides', 'new_guide.mdx'),
      'Pull ghcr.io/example/tool:1.4.0 first.\n',
    );
    const before = read(root, 'versions.json') + read(root, 'versions-map');

    expect(() => addMinor(root, '1.5.0', samples)).toThrow('version-1.4/how_to_guides/new_guide.mdx:1: Pull ghcr.io/example/tool:1.4.0 first.');
    expect(read(root, 'versions.json') + read(root, 'versions-map')).toBe(before);
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
    expect(existsSync(path.join(root, 'versioned_sidebars', 'version-1.5-sidebars.json'))).toBe(false);
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.4.0'));
  });

  it('fails without changing anything when the homepage does not install the latest release', () => {
    const root = makeSite();
    writeFileSync(path.join(root, 'src', 'components', 'ORAS_CLI', 'index.jsx'), jsx('1.3.6'));

    expect(() => addMinor(root, '1.5.0', samples)).toThrow('does not install 1.4.0');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n');
  });

  it('fails without changing anything without the values of the release', () => {
    const root = makeSite();

    expect(() => addMinor(root, '1.5.0')).toThrow('unexpected go directive undefined for 1.5.0');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n');
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.4.0'));
  });

  it('rejects a release that is not X.Y.0', () => {
    const root = makeSite();

    expect(() => addMinor(root, '1.5.1', samples)).toThrow('unexpected release "1.5.1"');
    expect(() => addMinor(root, '1.5.0-rc.1', samples)).toThrow('unexpected release "1.5.0-rc.1"');
    expect(() => addMinor(root, '../1.5.0', samples)).toThrow('unexpected release "../1.5.0"');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
  });
});

describe('command line', () => {
  it('plans and adds a minor', () => {
    const root = makeSite();
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

    const plan = run('plan', 'v1.5.1', 'v1.5.0', 'v1.4.2');
    expect(plan.status).toBe(0);
    expect(plan.stdout).toBe('["1.5.0"]\n');

    const add = run('1.5.0', JSON.stringify(samples));
    expect(add.status).toBe(0);
    expect(JSON.parse(add.stdout)).toMatchObject({ source: '1.4' });

    const again = run('1.5.0');
    expect(again.status).toBe(0);
    expect(again.stdout).toBe('\n');
  });
});
