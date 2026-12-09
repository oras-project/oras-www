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

import { addMinor, bumpPatch, olderMentions, planPatches, planReleases } from '../bump-patch';

const script = path.resolve(__dirname, '..', 'bump-patch.js');
const temporaryDirectories = [];

// The pinned places of a version's docs, as in version-1.4, and the history
// lines that must keep the version they name.
function installation(v) {
  return [
    `This guide demonstrates the installation steps of ORAS CLI \`v${v}\` on different platforms.`,
    `VERSION="${v}"`,
    `winget install oras --version ${v}`,
    `set "VERSION=${v}"`,
    `go install oras.land/oras/cmd/oras@v${v}`,
    `docker run -it --rm -v $(pwd):/workspace ghcr.io/oras-project/oras:v${v} help`,
    `alias doras='docker run -it --rm -v $(pwd):/workspace ghcr.io/oras-project/oras:v${v}'`,
    `      version: ${v}`,
    `Version:        ${v}`,
    '',
  ].join('\n');
}

function verifying(v) {
  return [
    `The following steps use \`v${v}\` on \`linux_amd64\` as an example. Replace the`,
    `$ gpg --verify oras_${v}_checksums.txt.asc oras_${v}_checksums.txt`,
    `oras_${v}_linux_amd64.tar.gz: OK`,
    `  - Build workflow:. .github/workflows/release-github.yml@refs/tags/v${v}`,
    `\`--source-ref refs/tags/v${v}\`. The command fails if the file was built from`,
    '',
  ].join('\n');
}

const history = (v) => [
  `Starting with v${v}, ORAS can read the same files.`,
  `- [ORAS CLI](../installation.mdx) v${v} or later.`,
  `In ORAS CLI v${v}, \`$HOME/.config/containers/registries.conf\` is an exception.`,
  '',
].join('\n');

const jsx = (v) => `content: 'VERSION=\\"${v}\\"\\ncurl -fLO ...'\n`;

function makeSite({ versions = ['1.4', '1.3'], map = '1.3 1.3.6\n1.4 1.4.0\n' } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'oras-www-bump-'));
  temporaryDirectories.push(root);
  writeFileSync(path.join(root, 'versions.json'), `${JSON.stringify(versions, null, 2)}\n`);
  writeFileSync(path.join(root, 'versions-map'), map);
  const exacts = new Map(map.trim().split('\n').map((line) => line.split(' ')));
  for (const [version, exact] of exacts) {
    const docs = path.join(root, 'versioned_docs', `version-${version}`);
    mkdirSync(path.join(docs, 'how_to_guides'), { recursive: true });
    mkdirSync(path.join(docs, 'commands'), { recursive: true });
    writeFileSync(path.join(docs, 'installation.mdx'), installation(exact));
    writeFileSync(path.join(docs, 'how_to_guides', 'verifying_binaries.mdx'), verifying(exact));
    writeFileSync(path.join(docs, 'how_to_guides', 'go_script.mdx'), `go mod edit --require oras.land/oras@v${exact}\n`);
    writeFileSync(path.join(docs, 'how_to_guides', 'registry_connections.mdx'), `   "User-Agent": "oras/${exact}"\n`);
    writeFileSync(path.join(docs, 'how_to_guides', 'containers_config.mdx'), history(exact));
    writeFileSync(path.join(docs, 'commands', 'oras_version.mdx'), `generated for ${exact}\n`);
    mkdirSync(path.join(docs, 'static'), { recursive: true });
    writeFileSync(path.join(docs, 'static', 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]));
    mkdirSync(path.join(root, 'versioned_sidebars'), { recursive: true });
    writeFileSync(path.join(root, 'versioned_sidebars', `version-${version}-sidebars.json`), `{"sidebar": "${version}"}\n`);
  }
  mkdirSync(path.join(root, 'src', 'components', 'ORAS_CLI'), { recursive: true });
  writeFileSync(path.join(root, 'src', 'components', 'ORAS_CLI', 'index.jsx'), jsx(exacts.get(versions[0])));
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

describe('planPatches', () => {
  it('picks the newest new patch of each documented minor', () => {
    const root = makeSite();
    const tags = ['v1.4.1', 'v1.4.2', 'v1.3.6', 'v1.3.7', 'v1.2.9', 'v1.5.0'];
    expect(planPatches(root, tags)).toEqual(['1.4.2', '1.3.7']);
  });

  it('ignores tags that are not plain releases and minors that only share a prefix', () => {
    const root = makeSite({ versions: ['1.10', '1.1'], map: '1.1 1.1.0\n1.10 1.10.0\n' });
    const tags = ['v1.10.1-rc.1', 'v1.1.1.1', '1.1.2', 'v1.1.9 ', 'v1.10.1', 'v1.1.1'];
    expect(planPatches(root, tags)).toEqual(['1.10.1', '1.1.1']);
  });

  it('ignores preview versions and patches that are already documented', () => {
    const root = makeSite({ versions: ['1.4', '1.5-preview'], map: '1.4 1.4.10\n1.5-preview 1.5.0-beta.1\n' });
    expect(planPatches(root, ['v1.4.9', 'v1.4.10', 'v1.5.1'])).toEqual([]);
  });
});

describe('bumpPatch', () => {
  it('replaces the pinned versions and keeps the history lines', () => {
    const root = makeSite();

    expect(bumpPatch(root, '1.4.1')).toBe('1.4.0');
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.1\n');
    expect(docs(root, '1.4', 'installation.mdx')).toBe(installation('1.4.1'));
    expect(docs(root, '1.4', 'how_to_guides/verifying_binaries.mdx')).toBe(verifying('1.4.1'));
    expect(docs(root, '1.4', 'how_to_guides/go_script.mdx')).toBe('go mod edit --require oras.land/oras@v1.4.1\n');
    expect(docs(root, '1.4', 'how_to_guides/registry_connections.mdx')).toBe('   "User-Agent": "oras/1.4.1"\n');
    expect(docs(root, '1.4', 'how_to_guides/containers_config.mdx')).toBe(history('1.4.0'));
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.4.1'));
    // Generated pages are refresh.sh's job.
    expect(docs(root, '1.4', 'commands/oras_version.mdx')).toBe('generated for 1.4.0\n');
    expect(docs(root, '1.3', 'installation.mdx')).toBe(installation('1.3.6'));
  });

  it('fails without changing anything when the homepage does not install the previous patch', () => {
    const root = makeSite();
    writeFileSync(path.join(root, 'src', 'components', 'ORAS_CLI', 'index.jsx'), jsx('1.3.6'));

    expect(() => bumpPatch(root, '1.4.1')).toThrow('does not install 1.4.0');
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n');
    expect(docs(root, '1.4', 'installation.mdx')).toBe(installation('1.4.0'));
  });

  it('updates the homepage for the latest release when a preview is listed first', () => {
    const root = makeSite({ versions: ['1.5-preview', '1.4'], map: '1.4 1.4.0\n1.5-preview 1.5.0-beta.1\n' });
    writeFileSync(path.join(root, 'src', 'components', 'ORAS_CLI', 'index.jsx'), jsx('1.4.0'));

    expect(bumpPatch(root, '1.4.1')).toBe('1.4.0');
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.4.1'));
  });

  it('leaves the homepage alone for a minor that is not the latest', () => {
    const root = makeSite();
    // Even when the homepage still names that minor's release.
    writeFileSync(path.join(root, 'src', 'components', 'ORAS_CLI', 'index.jsx'), jsx('1.3.6'));

    expect(bumpPatch(root, '1.3.7')).toBe('1.3.6');
    expect(docs(root, '1.3', 'installation.mdx')).toBe(installation('1.3.7'));
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.3.6'));
  });

  it('ignores a versions-map entry whose version is not in versions.json', () => {
    const root = makeSite({ versions: ['1.4'], map: '1.4 1.4.0\n' });
    writeFileSync(path.join(root, 'versions-map'), '1.3 1.3.6\n1.4 1.4.0\n');

    expect(bumpPatch(root, '1.3.7')).toBe('');
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n');
  });

  it('changes nothing when the patch is documented, older, or of an undocumented minor', () => {
    const root = makeSite();
    bumpPatch(root, '1.4.1');
    const before = docs(root, '1.4', 'installation.mdx') + read(root, 'versions-map');

    expect(bumpPatch(root, '1.4.1')).toBe('');
    expect(bumpPatch(root, '1.4.0')).toBe('');
    expect(bumpPatch(root, '1.5.0')).toBe('');
    expect(docs(root, '1.4', 'installation.mdx') + read(root, 'versions-map')).toBe(before);
  });

  it('fails without changing anything when the old version is left in an unexpected place', () => {
    const root = makeSite();
    const page = path.join(root, 'versioned_docs', 'version-1.4', 'how_to_guides', 'new_guide.mdx');
    writeFileSync(page, 'Pull ghcr.io/example/tool:1.4.0 first.\n');

    expect(() => bumpPatch(root, '1.4.1')).toThrow(
      'version-1.4/how_to_guides/new_guide.mdx:1: Pull ghcr.io/example/tool:1.4.0 first.',
    );
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n');
    expect(docs(root, '1.4', 'installation.mdx')).toBe(installation('1.4.0'));
  });

  it('does not match the old version inside a longer one', () => {
    const root = makeSite({ versions: ['1.4'], map: '1.4 1.4.1\n' });
    const page = path.join(root, 'versioned_docs', 'version-1.4', 'how_to_guides', 'go_script.mdx');
    writeFileSync(page, 'go mod edit --require oras.land/oras@v1.4.1\nSee v1.4.12, v1.40.1 and v11.4.1 for later changes.\n');

    expect(bumpPatch(root, '1.4.2')).toBe('1.4.1');
    expect(docs(root, '1.4', 'how_to_guides/go_script.mdx')).toBe(
      'go mod edit --require oras.land/oras@v1.4.2\nSee v1.4.12, v1.40.1 and v11.4.1 for later changes.\n',
    );
  });

  it('rejects a release that is not major.minor.patch', () => {
    const root = makeSite();
    expect(() => bumpPatch(root, '1.4.1-rc.1')).toThrow('unexpected release "1.4.1-rc.1"');
    expect(() => bumpPatch(root, '../1.4.1')).toThrow('unexpected release "../1.4.1"');
  });
});

describe('command line', () => {
  it('plans and bumps', () => {
    const root = makeSite();
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

    const plan = run('plan', 'v1.4.1', 'v1.3.6', 'v1.5.0');
    expect(plan.status).toBe(0);
    expect(plan.stdout).toBe('["1.5.0","1.4.1"]\n');

    const bump = run('1.4.1');
    expect(bump.status).toBe(0);
    expect(bump.stdout).toBe('1.4.0\n');

    const minor = run('1.5.0');
    expect(minor.status).toBe(0);
    expect(minor.stdout).toBe('1.4.1\n');
    expect(JSON.parse(read(root, 'versions.json'))[0]).toBe('1.5');
  });
});

describe('addMinor', () => {
  it('copies the latest docs for a new minor, with its pins and the homepage bumped', () => {
    const root = makeSite();

    expect(addMinor(root, '1.5.0')).toBe('1.4.0');
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.5', '1.4', '1.3']);
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');
    expect(docs(root, '1.5', 'installation.mdx')).toBe(installation('1.5.0'));
    expect(docs(root, '1.5', 'how_to_guides/verifying_binaries.mdx')).toBe(verifying('1.5.0'));
    expect(docs(root, '1.5', 'how_to_guides/go_script.mdx')).toBe('go mod edit --require oras.land/oras@v1.5.0\n');
    // History lines still name the release that introduced the feature.
    expect(docs(root, '1.5', 'how_to_guides/containers_config.mdx')).toBe(history('1.4.0'));
    expect(readFileSync(path.join(root, 'versioned_docs', 'version-1.5', 'static', 'logo.png'))).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]),
    );
    expect(read(root, 'versioned_sidebars', 'version-1.5-sidebars.json')).toBe('{"sidebar": "1.4"}\n');
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.5.0'));
    expect(docs(root, '1.4', 'installation.mdx')).toBe(installation('1.4.0'));
  });

  it('bumps a preview pinned to another prerelease than versions-map names', () => {
    const root = makeSite({ versions: ['1.4', '1.3', '1.5-preview'], map: '1.3 1.3.6\n1.4 1.4.0\n1.5-preview 1.5.0-rc.2\n' });
    writeFileSync(path.join(root, 'versioned_docs', 'version-1.5-preview', 'installation.mdx'), installation('1.5.0-beta.4'));

    expect(addMinor(root, '1.5.0')).toBe('1.5.0-rc.2');
    expect(docs(root, '1.5', 'installation.mdx')).toBe(installation('1.5.0'));
  });

  it('refuses a preview named other than X.Y-preview', () => {
    const root = makeSite({ versions: ['1.4', '1.3', '1.5.0-preview'], map: '1.3 1.3.6\n1.4 1.4.0\n1.5.0-preview 1.5.0-rc.1\n' });

    expect(() => addMinor(root, '1.5.0')).toThrow('1.5.0-preview');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
  });

  it('promotes a preview of the minor instead of copying', () => {
    const root = makeSite({ versions: ['1.4', '1.3', '1.5-preview'], map: '1.3 1.3.6\n1.4 1.4.0\n1.5-preview 1.5.0-beta.1\n' });

    expect(addMinor(root, '1.5.0')).toBe('1.5.0-beta.1');
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.5', '1.4', '1.3']);
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n1.5 1.5.0\n');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5-preview'))).toBe(false);
    expect(existsSync(path.join(root, 'versioned_sidebars', 'version-1.5-preview-sidebars.json'))).toBe(false);
    expect(read(root, 'versioned_sidebars', 'version-1.5-sidebars.json')).toBe('{"sidebar": "1.5-preview"}\n');
    expect(docs(root, '1.5', 'installation.mdx')).toBe(installation('1.5.0'));
    expect(read(root, 'src', 'components', 'ORAS_CLI', 'index.jsx')).toBe(jsx('1.5.0'));
  });

  it('changes nothing for a documented minor or an older minor', () => {
    const root = makeSite();
    const before = read(root, 'versions.json') + read(root, 'versions-map');

    expect(addMinor(root, '1.4.0')).toBe('');
    expect(addMinor(root, '1.2.0')).toBe('');
    expect(addMinor(root, '1.4.7')).toBe('');
    expect(read(root, 'versions.json') + read(root, 'versions-map')).toBe(before);
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
  });

  it('adds a minor from its newest patch', () => {
    const root = makeSite();

    expect(addMinor(root, '1.5.2')).toBe('1.4.0');
    expect(read(root, 'versions-map')).toBe('1.3 1.3.6\n1.4 1.4.0\n1.5 1.5.2\n');
    expect(docs(root, '1.5', 'installation.mdx')).toBe(installation('1.5.2'));
  });

  it('fails before changing anything when the preview sidebar is missing or the target exists', () => {
    const preview = makeSite({ versions: ['1.4', '1.3', '1.5-preview'], map: '1.3 1.3.6\n1.4 1.4.0\n1.5-preview 1.5.0-beta.1\n' });
    rmSync(path.join(preview, 'versioned_sidebars', 'version-1.5-preview-sidebars.json'));
    expect(() => addMinor(preview, '1.5.0')).toThrow('version-1.5-preview-sidebars.json');
    expect(existsSync(path.join(preview, 'versioned_docs', 'version-1.5-preview'))).toBe(true);
    expect(existsSync(path.join(preview, 'versioned_docs', 'version-1.5'))).toBe(false);

    const taken = makeSite();
    mkdirSync(path.join(taken, 'versioned_docs', 'version-1.5'));
    expect(() => addMinor(taken, '1.5.0')).toThrow('version-1.5 already exists');
    expect(JSON.parse(read(taken, 'versions.json'))).toEqual(['1.4', '1.3']);
  });

  it('fails when versions-map has no entry for the preview', () => {
    const root = makeSite({ versions: ['1.4', '1.3', '1.5-preview'], map: '1.3 1.3.6\n1.4 1.4.0\n1.5-preview 1.5.0-beta.1\n' });
    writeFileSync(path.join(root, 'versions-map'), '1.3 1.3.6\n1.4 1.4.0\n');

    expect(() => addMinor(root, '1.5.0')).toThrow('1.5-preview is missing from versions-map');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5-preview'))).toBe(true);
  });

  it('fails without changing anything when the latest docs keep the old version elsewhere', () => {
    const root = makeSite();
    writeFileSync(path.join(root, 'versioned_docs', 'version-1.4', 'how_to_guides', 'new_guide.mdx'), 'Pin tool:1.4.0 here.\n');

    expect(() => addMinor(root, '1.5.0')).toThrow('version-1.4/how_to_guides/new_guide.mdx:1: Pin tool:1.4.0 here.');
    expect(existsSync(path.join(root, 'versioned_docs', 'version-1.5'))).toBe(false);
    expect(JSON.parse(read(root, 'versions.json'))).toEqual(['1.4', '1.3']);
  });
});

describe('olderMentions', () => {
  it('lists pins that had fallen behind, and mentions of the old minor, in a new minor', () => {
    const root = makeSite({ versions: ['1.4', '1.3'], map: '1.3 1.3.6\n1.4 1.4.1\n' });
    const guides = path.join(root, 'versioned_docs', 'version-1.4', 'how_to_guides');
    writeFileSync(path.join(guides, 'go_script.mdx'), 'go mod edit --require oras.land/oras@v1.4.0\nRun it with oras 1.4.0 first.\n');
    writeFileSync(
      path.join(guides, 'formats.mdx'),
      'The flags are experimental in ORAS CLI v1.4.\nSee v1.40.1 and v11.4.1.\nIn ORAS CLI v1.4, `--format` is experimental.\nThe spec needs TLS 1.4 and HTTP 1.4.\n',
    );
    writeFileSync(path.join(guides, 'containers_config.mdx'), history('1.4.0'));

    expect(addMinor(root, '1.5.0')).toBe('1.4.1');
    expect(olderMentions(root, '1.5', '1.4', '1.5.0')).toEqual([
      'versioned_docs/version-1.5/how_to_guides/formats.mdx:1: The flags are experimental in ORAS CLI v1.4.',
      'versioned_docs/version-1.5/how_to_guides/formats.mdx:3: In ORAS CLI v1.4, `--format` is experimental.',
      'versioned_docs/version-1.5/how_to_guides/go_script.mdx:1: go mod edit --require oras.land/oras@v1.4.0',
      'versioned_docs/version-1.5/how_to_guides/go_script.mdx:2: Run it with oras 1.4.0 first.',
    ]);
  });

  it('lists older patches but not the release, the minor or history lines, after a patch', () => {
    const root = makeSite({ versions: ['1.4', '1.3'], map: '1.3 1.3.6\n1.4 1.4.1\n' });
    const guides = path.join(root, 'versioned_docs', 'version-1.4', 'how_to_guides');
    writeFileSync(path.join(guides, 'go_script.mdx'), 'go mod edit --require oras.land/oras@v1.4.0\nThis is ORAS CLI 1.4.\nFixed in 1.4.0.\n');
    writeFileSync(path.join(guides, 'containers_config.mdx'), history('1.4.0'));

    expect(bumpPatch(root, '1.4.2')).toBe('1.4.1');
    // A pin that had fallen behind is reported, not changed: it may be an example on purpose.
    expect(docs(root, '1.4', 'how_to_guides/go_script.mdx')).toBe('go mod edit --require oras.land/oras@v1.4.0\nThis is ORAS CLI 1.4.\nFixed in 1.4.0.\n');
    expect(olderMentions(root, '1.4', '1.4', '1.4.2')).toEqual([
      'versioned_docs/version-1.4/how_to_guides/go_script.mdx:1: go mod edit --require oras.land/oras@v1.4.0',
      'versioned_docs/version-1.4/how_to_guides/go_script.mdx:3: Fixed in 1.4.0.',
    ]);
  });
});

describe('planReleases', () => {
  it('adds the newest new minor to the new patches, and never an older minor', () => {
    const root = makeSite();
    const tags = ['v1.6.0', 'v1.5.0', 'v1.6.1', 'v1.4.1', 'v1.1.0', 'v1.3.6'];
    expect(planReleases(root, tags)).toEqual(['1.6.1', '1.4.1']);
  });

  it('uses the newest patch of the new minor', () => {
    const root = makeSite();
    expect(planReleases(root, ['v1.5.0', 'v1.5.2', 'v1.5.1'])).toEqual(['1.5.2']);
  });

  it('does not add back a retired minor', () => {
    const root = makeSite();
    expect(planReleases(root, ['v1.1.0', 'v1.2.0', 'v1.4.1'])).toEqual(['1.4.1']);
  });
});
