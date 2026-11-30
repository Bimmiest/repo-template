#!/usr/bin/env node
/**
 * Keeps each listed repository in step with the template (#93, estate ADR
 * 0042). The list file names the repositories and the files that the template
 * owns: the files that a repository takes as they are. For each repository,
 * this script compares those files on its default branch with the template.
 * When one differs, it opens an issue and a pull request there, so that the
 * change goes through the CI and the review of that repository. It never
 * pushes to the default branch.
 *
 *   node scripts/template-sync.mjs --list <file>              a dry run of each listed repository
 *   node scripts/template-sync.mjs --list <file> --repo <r>   a dry run of <r>, also when it is not listed
 *   node scripts/template-sync.mjs --list <file> --apply      open or update the pull requests
 *
 *   --trailer <line>   a line to add at the end of the commit message (repeatable)
 *
 * The template is the directory of the list file, so the Forgejo template can
 * run this script from a clone of repo-template with its own list. The same
 * script serves both forges: git does the files, and the API calls are the
 * ones that GitHub and Forgejo share. `TEMPLATE_SYNC_TOKEN` is the token for
 * the API and for git, and `TEMPLATE_SYNC_USER` is its user name for git
 * (default `x-access-token`). A dry run needs no token for a public
 * repository. Git takes the token from the environment, never from an
 * argument, so it is not in the process list.
 *
 * Exits 0 when each repository is in step or has its pull request, 1 when a
 * repository failed, and 2 on a bad list or a bad argument. A dry run that
 * finds a difference exits 0: the difference is the report.
 */
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/** The prefix of the branch of a sync pull request. The issue number follows it. */
export const BRANCH = 'chore/template-sync-';

/** An error that stops the run with exit code 2. */
export class UsageError extends Error {}

/**
 * The list in the text `text`, checked: `template` (the name of the template
 * repository), `git` and `api` (the base URLs of the forge), `files`, and
 * `repositories`, a map from each name to `{ keep: { <file>: <reason> } }`.
 */
export function readList(text) {
  const list = JSON.parse(text);
  for (const key of ['template', 'git', 'api']) {
    if (typeof list[key] !== 'string' || list[key] === '') throw new UsageError(`The list needs "${key}".`);
  }
  if (
    !Array.isArray(list.files) ||
    list.files.some((f) => typeof f !== 'string' || f.startsWith('/') || f.includes('..'))
  ) {
    throw new UsageError('"files" must be a list of paths in the template.');
  }
  if (typeof list.repositories !== 'object' || list.repositories === null)
    throw new UsageError('The list needs "repositories".');
  for (const [name, entry] of Object.entries(list.repositories)) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw new UsageError(`"${name}" is not <owner>/<repository>.`);
    for (const [file, reason] of Object.entries(entry.keep ?? {})) {
      if (!list.files.includes(file))
        throw new UsageError(`${name} keeps ${file}, which is not in "files". Remove the entry.`);
      if (typeof reason !== 'string' || !reason.trim()) throw new UsageError(`${name} keeps ${file} with no reason.`);
    }
  }
  return list;
}

/** Whether the file at `file` is executable by its owner. Git records only that bit. */
const executable = (file) => (statSync(file).mode & 0o100) !== 0;

/**
 * The files of `files` that differ between the template at `template` and the
 * checkout at `checkout`, except the ones in `keep`: each with `add` when the
 * checkout has no such file, and `change` when its content or its executable
 * bit differs.
 */
export function differences(template, checkout, files, keep = {}) {
  const found = [];
  for (const file of files) {
    if (Object.hasOwn(keep, file)) continue;
    const source = path.join(template, file);
    if (!existsSync(source)) throw new UsageError(`${file} is in "files", and the template has no such file.`);
    const target = path.join(checkout, file);
    if (!existsSync(target)) found.push({ file, kind: 'add' });
    else if (!readFileSync(source).equals(readFileSync(target)) || executable(source) !== executable(target)) {
      found.push({ file, kind: 'change' });
    }
  }
  return found;
}

/** Copies each file of `found` from the template to the checkout, with its executable bit. */
export function copy(template, checkout, found) {
  for (const { file } of found) {
    const target = path.join(checkout, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(path.join(template, file)));
    chmodSync(target, executable(path.join(template, file)) ? 0o755 : 0o644);
  }
}

/** The environment for git: the token as basic auth, through config in the environment. */
function gitEnv(token, user) {
  if (!token) return process.env;
  const basic = Buffer.from(`${user}:${token}`).toString('base64');
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.extraHeader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

/** The forge API: GitHub and Forgejo take the same paths and bodies for these calls. */
function forge(api, token) {
  return async (method, route, body) => {
    const response = await fetch(`${api}${route}`, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `token ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok)
      throw new Error(`${method} ${route}: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
    return response.json();
  };
}

/** The text that says which files a sync takes, one Markdown list item for each. */
export function fileList(found) {
  return found.map(({ file, kind }) => `- \`${file}\` (${kind === 'add' ? 'new' : 'changed'})`).join('\n');
}

/** Compares one repository with the template, and opens or updates its pull request when `apply`. */
async function syncOne({ list, template, sha, name, apply, token, user, trailers, log }) {
  const env = gitEnv(token, user);
  const run = (cwd, ...args) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const call = forge(list.api, token);
  const keep = list.repositories[name]?.keep ?? {};
  const work = mkdtempSync(path.join(tmpdir(), 'template-sync-'));
  try {
    // An open sync pull request is updated, not opened again. A dry run compares with the default branch.
    const open = apply
      ? (await call('GET', `/repos/${name}/pulls?state=open&per_page=100&limit=50`)).find(
          (pr) => pr.head.ref.startsWith(BRANCH) && pr.head.repo?.full_name === name,
        )
      : undefined;
    run(
      work,
      'clone',
      '--quiet',
      '--depth',
      '1',
      ...(open ? ['--branch', open.head.ref] : []),
      `${list.git}/${name}.git`,
      'repo',
    );
    const checkout = path.join(work, 'repo');
    const base = run(checkout, 'branch', '--show-current');
    const found = differences(template, checkout, list.files, keep);
    for (const [file, reason] of Object.entries(keep)) log(`${name}: keeps ${file}: ${reason}`);
    if (found.length === 0) {
      log(
        `${name}: in step with ${list.template} at ${sha.slice(0, 7)}${open ? ` (pull request #${open.number})` : ''}.`,
      );
      return;
    }
    for (const { file, kind } of found) log(`${name}: ${kind} ${file}`);
    if (!apply) return;
    const title = `Take the template files of ${list.template} at ${sha.slice(0, 7)}`;
    const why = `${list.template} owns these files, and lists this repository in \`.template-sync.json\` (estate ADR 0042). A file that this repository changes on purpose goes in \`keep\` there, with the reason.`;
    copy(template, checkout, found);
    // --force: the template owns the file, so a .gitignore of the repository
    // (for example one that ignores `.claude`) does not keep it out.
    run(checkout, 'add', '--force', '--', ...found.map((f) => f.file));
    // The issue comes after the files are staged, so a run that cannot stage them leaves no issue behind.
    const issue = open
      ? open.head.ref.slice(BRANCH.length)
      : String((await call('POST', `/repos/${name}/issues`, { title, body: `${why}\n\n${fileList(found)}` })).number);
    const branch = `${BRANCH}${issue}`;
    const message = [title, `${why}\n\n${fileList(found)}`, `Closes #${issue}`, trailers.join('\n')]
      .filter(Boolean)
      .join('\n\n');
    run(checkout, 'commit', '--quiet', '-m', message);
    run(checkout, 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`);
    if (open) {
      log(`${name}: updated pull request #${open.number}.`);
      return;
    }
    const body = `${why}\n\n${fileList(found)}\n\nA red check here is a finding of this repository's gates on the template's files: fix it on this branch, or keep the file with its reason.\n\nCloses #${issue}`;
    const pr = await call('POST', `/repos/${name}/pulls`, { title, head: branch, base, body });
    log(`${name}: opened pull request #${pr.number}, for issue #${issue}.`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Runs the sync with the command-line arguments `argv`, and gives the exit code. */
export async function main(argv, { env = process.env, log = console.log, error = console.error } = {}) {
  const { values } = parseArgs({
    args: argv,
    options: {
      list: { type: 'string' },
      repo: { type: 'string', multiple: true },
      apply: { type: 'boolean', default: false },
      trailer: { type: 'string', multiple: true },
    },
  });
  if (!values.list) throw new UsageError('Give the list file: --list <file>.');
  const list = readList(readFileSync(values.list, 'utf8'));
  const template = path.dirname(path.resolve(values.list));
  const names = values.repo ?? Object.keys(list.repositories);
  // Only a listed repository takes a pull request: the list is what the reviewers of the template approved.
  const unlisted = names.filter((n) => !Object.hasOwn(list.repositories, n));
  if (values.apply && unlisted.length)
    throw new UsageError(`Not in the list, so no pull request: ${unlisted.join(', ')}.`);
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: template, encoding: 'utf8' }).trim();
  const token = env.TEMPLATE_SYNC_TOKEN ?? '';
  if (values.apply && !token) throw new UsageError('--apply needs TEMPLATE_SYNC_TOKEN.');
  let failed = 0;
  for (const name of names) {
    try {
      await syncOne({
        list,
        template,
        sha,
        name,
        apply: values.apply,
        token,
        user: env.TEMPLATE_SYNC_USER ?? 'x-access-token',
        trailers: values.trailer ?? [],
        log,
      });
    } catch (e) {
      if (e instanceof UsageError) throw e;
      failed += 1;
      error(`${name}: failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return failed ? 1 : 0;
}

// Importing this file (the test does) must not run it.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(path.resolve(process.argv[1]))).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(e instanceof Error ? e.message : String(e));
      process.exitCode = e instanceof UsageError ? 2 : 1;
    },
  );
}
