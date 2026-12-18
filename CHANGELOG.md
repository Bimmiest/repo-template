# Changelog

This file records the notable changes to new-repo, newest first. Each entry says what changed for a user, in one or two sentences, with the issue link. The reasons for larger design choices are in [`docs/adr/`](docs/adr/README.md).

A release changes `Unreleased` to `x.y.z — YYYY-MM-DD`, and adds a new `Unreleased` above it ([CONTRIBUTING](CONTRIBUTING.md#releases)).

---

## Unreleased

### Added

- The repository, from [`repo-template`](https://github.com/Bimmiest/repo-template).
- Two lint rules for comments: `comments/no-history` reports a comment that tells the history of a change, and `comments/issue-cited-once` reports a comment block that cites one issue more than once ([#102](https://github.com/Bimmiest/repo-template/issues/102)).
- The workflow rules of `scripts/check.mjs` read `.forgejo/workflows/` and `.forgejo/actions/` too, so a Forgejo repository can use the script ([#113](https://github.com/Bimmiest/repo-template/issues/113)).
