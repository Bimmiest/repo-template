import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copy, differences, fileList, main, readList, UsageError } from './template-sync.mjs';
import { removeTempDirs, tempDir } from './test-repository.mjs';

afterEach(removeTempDirs);

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** A list with the required keys, and `extra` over them. */
const list = (extra = {}) =>
  JSON.stringify({
    template: 'o/t',
    git: 'https://g',
    api: 'https://a',
    files: ['a.txt'],
    repositories: { 'o/r': {} },
    ...extra,
  });

/** A directory with each file of `files`, a map from path to text. */
function tree(files) {
  const root = tempDir();
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

describe('readList', () => {
  it('reads a list with the required keys', () => {
    expect(readList(list()).repositories).toEqual({ 'o/r': {} });
  });

  it('refuses a list with a missing key, a path out of the template, or a bad repository name', () => {
    expect(() => readList(list({ api: '' }))).toThrow(UsageError);
    expect(() => readList(list({ files: ['../x'] }))).toThrow(UsageError);
    expect(() => readList(list({ repositories: { 'no-owner': {} } }))).toThrow(UsageError);
  });

  it('refuses a kept file that is not in the files, and a kept file with no reason', () => {
    expect(() => readList(list({ repositories: { 'o/r': { keep: { 'b.txt': 'why' } } } }))).toThrow(UsageError);
    expect(() => readList(list({ repositories: { 'o/r': { keep: { 'a.txt': ' ' } } } }))).toThrow(UsageError);
  });
});

describe('differences and copy', () => {
  it('finds a new file and a changed file, and passes an equal file and a kept file', () => {
    const template = tree({ 'new.txt': 'n', 'changed.txt': 'two', 'same.txt': 's', 'kept.txt': 'k' });
    const checkout = tree({ 'changed.txt': 'one', 'same.txt': 's', 'kept.txt': 'other' });
    const found = differences(template, checkout, ['new.txt', 'changed.txt', 'same.txt', 'kept.txt'], {
      'kept.txt': 'why',
    });
    expect(found).toEqual([
      { file: 'new.txt', kind: 'add' },
      { file: 'changed.txt', kind: 'change' },
    ]);
    expect(fileList(found)).toBe('- `new.txt` (new)\n- `changed.txt` (changed)');
  });

  it('finds a file whose executable bit differs, and copies the content with the bit', () => {
    const template = tree({ 'hooks/pre-push': '#!/bin/sh\n' });
    chmodSync(path.join(template, 'hooks/pre-push'), 0o755);
    const checkout = tree({ 'hooks/pre-push': '#!/bin/sh\n' });
    const found = differences(template, checkout, ['hooks/pre-push']);
    expect(found).toEqual([{ file: 'hooks/pre-push', kind: 'change' }]);
    copy(template, checkout, found);
    expect(statSync(path.join(checkout, 'hooks/pre-push')).mode & 0o100).toBe(0o100);
    expect(differences(template, checkout, ['hooks/pre-push'])).toEqual([]);
  });

  it('refuses a file that the template does not have', () => {
    expect(() => differences(tree({}), tree({}), ['gone.txt'])).toThrow(UsageError);
  });
});

describe('the list of this template', () => {
  const real = readList(readFileSync(path.join(ROOT, '.template-sync.json'), 'utf8'));

  it('names files that the template has', () => {
    expect(real.files.filter((file) => !existsSync(path.join(ROOT, file)))).toEqual([]);
  });

  it('names each module that a listed module imports, so that a synced script can run', () => {
    const missing = [];
    for (const file of real.files.filter((f) => f.endsWith('.mjs'))) {
      const text = readFileSync(path.join(ROOT, file), 'utf8');
      for (const [, spec] of text.matchAll(/^import [^;]*? from '(\.{1,2}\/[^']+)';$/gms)) {
        const target = path.posix.join(path.posix.dirname(file), spec);
        if (!real.files.includes(target)) missing.push(`${file} imports ${target}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('main', () => {
  it('refuses a pull request in a repository that is not in the list', async () => {
    const dir = tree({ '.template-sync.json': list(), 'a.txt': 'a' });
    await expect(
      main(['--list', path.join(dir, '.template-sync.json'), '--repo', 'o/other', '--apply'], {
        env: { TEMPLATE_SYNC_TOKEN: 't' },
      }),
    ).rejects.toThrow(UsageError);
  });
});
