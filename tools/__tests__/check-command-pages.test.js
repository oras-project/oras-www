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
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checkCommandPages } from '../check-command-pages';

const script = path.resolve(__dirname, '..', 'check-command-pages.js');
const temporaryDirectories = [];

const page = [
  '---',
  'title: oras push',
  'sidebar_position: 10',
  '---',
  '',
  '# oras push',
  '',
  'Push files to a registry \\<name\\> \\{x\\}, see `a \\<b\\>`',
  '',
  '```',
  'oras push <name>{:<tag>} [file]',
  'import nothing, this is code',
  '```',
  '',
  '* [oras](./use_oras_cli)',
  '',
].join('\n');

function pagesDirectory(files) {
  const directory = mkdtempSync(path.join(tmpdir(), 'oras-www-pages-'));
  temporaryDirectories.push(directory);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('checkCommandPages', () => {
  it('accepts escaped generated pages', () => {
    expect(checkCommandPages(pagesDirectory({ 'oras_push.mdx': page, 'use_oras_cli.mdx': page }))).toEqual([]);
  });

  it('accepts the committed command pages', () => {
    const root = path.resolve(__dirname, '..', '..', 'versioned_docs');
    for (const version of readdirSync(root)) {
      const directory = pagesDirectory({});
      const commands = path.join(root, version, 'commands');
      for (const name of readdirSync(commands).filter((name) => name.endsWith('.mdx'))) {
        copyFileSync(path.join(commands, name), path.join(directory, name));
      }
      expect(checkCommandPages(directory)).toEqual([]);
    }
  });

  it('rejects JSX, expressions and module statements outside code', () => {
    const directory = pagesDirectory({
      'oras_a.mdx': `${page}<script>alert(1)</script>\n`,
      'oras_b.mdx': `${page}Total: {1 + 1}\n`,
      'oras_c.mdx': `${page}import X from '@site/src/x';\n`,
      'oras_d.mdx': `${page}  export const y = 1;\n`,
    });

    expect(checkCommandPages(directory)).toEqual([
      'oras_a.mdx:16: unescaped < or { outside code',
      'oras_b.mdx:16: unescaped < or { outside code',
      'oras_c.mdx:16: import or export outside code',
      'oras_d.mdx:16: import or export outside code',
    ]);
  });

  it('rejects anything but regular .mdx files with plain names', () => {
    const directory = pagesDirectory({ 'oras_push.mdx': page, 'notes.txt': 'x', '.hidden.mdx': page });
    mkdirSync(path.join(directory, 'nested.mdx'));
    symlinkSync('../../../.github/workflows/test.yml', path.join(directory, 'oras_link.mdx'));

    expect(checkCommandPages(directory).sort()).toEqual([
      '.hidden.mdx: not a regular .mdx file with a plain name',
      'nested.mdx: not a regular .mdx file with a plain name',
      'notes.txt: not a regular .mdx file with a plain name',
      'oras_link.mdx: not a regular .mdx file with a plain name',
    ]);
  });

  it('rejects an empty directory', () => {
    expect(checkCommandPages(pagesDirectory({}))).toEqual(['no command pages']);
  });

  it('exits non-zero and prints the problems', () => {
    const directory = pagesDirectory({ 'oras_a.mdx': `${page}{x}\n` });
    const result = spawnSync(process.execPath, [script, directory], { encoding: 'utf8' });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('oras_a.mdx:16: unescaped < or { outside code');
    expect(spawnSync(process.execPath, [script, pagesDirectory({ 'oras_a.mdx': page })]).status).toBe(0);
  });
});
