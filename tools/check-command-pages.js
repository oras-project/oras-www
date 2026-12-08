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

// Checks that a directory holds only command pages as genclidoc writes them:
// regular .mdx files with plain names, whose text outside code fences has no
// MDX import or export and no unescaped < or {. Such a page can't add JSX or
// JavaScript to the site. sync-oras-releases.yml runs it on pages built in a
// job that also ran npm packages, before it commits them.
//
// Usage: node tools/check-command-pages.js <directory>

const fs = require('node:fs');
const path = require('node:path');

function checkCommandPages(directory) {
  const problems = [];
  const names = fs.readdirSync(directory);
  if (names.length === 0) {
    return ['no command pages'];
  }
  for (const name of names) {
    const file = path.join(directory, name);
    if (!/^[a-z0-9][a-z0-9_.-]*\.mdx$/i.test(name) || !fs.lstatSync(file).isFile()) {
      problems.push(`${name}: not a regular .mdx file with a plain name`);
      continue;
    }
    let inFence = false;
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (line.trim().startsWith('```')) {
          inFence = !inFence;
        } else if (!inFence && /^\s*(import|export)\b/.test(line)) {
          problems.push(`${name}:${i + 1}: import or export outside code`);
        } else if (!inFence && /(^|[^\\])[<{]/.test(line)) {
          problems.push(`${name}:${i + 1}: unescaped < or { outside code`);
        }
      });
  }
  return problems;
}

if (require.main === module) {
  const problems = checkCommandPages(process.argv[2]);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}

module.exports = { checkCommandPages };
