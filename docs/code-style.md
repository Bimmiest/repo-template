---
type: reference
---

# Code style

The rules for the layout, the lint and the types of the code, and for code comments, with their reasons. CONTRIBUTING.md has the summary.

## The rules

- **Prettier controls the layout** (`npm run format`). The configuration is
  `.prettierrc.json`. Put generated files in `.prettierignore`, with the name
  of the script that makes them.
- **ESLint finds mistakes.** The preset is typescript-eslint
  `strictTypeChecked`, with type information. Each rule that differs from
  the preset has its reason next to it in `eslint.config.js`. If a rule is
  wrong for this code, turn it off there, with a sentence that says why. Do
  not use `eslint-disable` at the call site: `scripts/check.mjs` fails a new
  one in CI, and the hooks refuse it before the commit
  ([the rule checks](ci.md#the-rule-checks)). One deliberate exception
  (for example, a deprecated API that you use on purpose) gets a block for
  its file in the config, with the reason.
- **Do not use `!` in code that ships.** Narrow the type instead: destructure
  the value, iterate instead of index, or compare with `undefined`. Tests can
  use `!`.
- **Each diagnostic has a code** (Bimmiest/repo-template#56). This applies
  to a program that gives diagnostics (errors, warnings, findings) to a user
  or to a caller. The diagnostic type has a required `code` field, and its
  type is one union. Thus the compiler refuses a diagnostic with no code, or
  with a code that is not in the union. The message text stays next to the
  condition that gives it. A test asserts the code and the data, never a part
  of the message, so a change of the words breaks no behaviour test. Lint
  refuses `.message` in an `expect(...)` and in `expect.objectContaining(...)`
  in a test. Assert a thrown error with `toThrow()`. A code is public after
  its first release: to rename or remove a code is a major version.
- **A `switch` over a union has no `default`.** Then the exhaustiveness rule
  makes a new member a compile error at each `switch`.
- **Size limits:** 100 lines for each function and a cyclomatic complexity of
  25. Blank lines and comments do not count, so continue to write the
  reasons. A function has a maximum of four parameters, and a function that
  needs more takes one options object, so that each call names its values.
  Tests do not have the limits of length and complexity, but they keep the
  limit of four parameters.
- **Imports** are in three groups: Node built-ins, packages, then the files
  of the project. `eslint --fix` sorts them.
- **A layer that must stay pure** (for example a simulation engine or a
  parser) gets a `no-restricted-imports` block. The block names what the
  layer must not import, and why. A test lints a real import line against
  the rule, so that a change to the configuration cannot stop the rule
  without a failure. `eslint.config.js` has a commented example of the block.
- **Do not keep state that changes at module level**
  (Bimmiest/repo-template#55). State that changes belongs to the object that
  owns the operation, and the operation gets it in its context. A
  module-level `let` is a hidden input to each function that reads it. Two
  callers in one process share it, and a test cannot give it a different
  value. Lint refuses a `let` at the top level of a module, except in a
  test, where a `let` that `beforeEach` sets shares a fixture. Lint does not
  find a module-level `const` that holds a `Map` or a `Set`, so a reviewer
  must find a cache of that form.

  If a block for the same files has a `no-restricted-syntax` list, merge the
  two lists into one. A later block replaces the list of an earlier block,
  and does not add to it.
- **When you adopt a rule over existing code**, list the findings of that
  day in `scripts/lint-allowlist.json`, by file and by rule.
  `eslint.config.js` turns each listed rule off for its file. CI's
  `lint-allowlist-check` lints the listed files with the rules on again, and
  fails when a count differs. New code gets no exceptions. The list only
  gets shorter. When you fix a listed finding, lower its count in the same
  change.
- **TypeScript** is strict, with the extra flags in `tsconfig.base.json`.
  Each flag has its reason. Pin `typescript` with `~`, not `^`: TypeScript
  does not follow semantic versioning, and it moves with typescript-eslint.

## Code comments

The code tells the reader what it does. A comment tells the reader what the
code cannot tell. These rules apply to new code and to the code that you
change. They come from the Google style guides, *Clean Code*, *Code Complete*,
*A Philosophy of Software Design* and the Stack Overflow guide to code
comments (2021).

1. **A comment says why:** the constraint, the rule from a specification, or
   the failure that the code prevents. Do not repeat what the code does.
2. **Write the comment for the code as it is now.** Do not tell the history
   of a change ("now", "before", "changed to"). The commit message has the
   history. If the history explains a decision, link it: `(#123)` or
   `See docs/adr/NNNN-title.md.`
3. **Each exported function, class, type and constant has a TSDoc comment**
   (`/** … */`). It says what the export does for the caller, and what it
   promises. It does not say how. A comment that only repeats the name and
   the types of the export breaks rule 1. State what the caller can rely on:
   for example the units, the errors that the export throws, when it returns
   `undefined`, and its side effects.
4. **If a comment is difficult to write, make the code clearer first.** Then
   write the comment for the part that is still not clear.
5. **Use the same quantity of comments as the file that you change.**
6. **Put the reason next to the code that it explains.** The comment at the
   top of a file says what the file is for, and what it does not do.
7. **Link the source of a fact:** the section of a specification, the origin
   of copied code, or the issue of the bug that the code prevents.
8. **Do not keep code in a comment.** Git keeps the old version.
9. **A TODO names its issue:** `TODO(#123): what is not done.`
10. **A shortcut with a known limit says so:**
    `shortcut: <the limit>, <when to change it>.` The "when" is a condition
    that a reader can check: a size, a version, a date or an issue. A
    shortcut that cannot name such a condition is debt. Write it as a
    `TODO(#123)` with its issue (rule 9).
11. **When your change makes a comment false, change the comment in the same
    commit.**
12. **Name a constant, and do not repeat its value.** A comment that names
    `CACHE_LIMIT` stays true when the value changes. A measurement goes in an
    ADR or in a test, and the comment links it.
13. **A comment block has a maximum of 10 lines of text.** Put a longer
    reason in `docs/` or in an ADR, and end the block with a pointer to it:
    `See docs/adr/NNNN-title.md.` When each function has a paragraph, a
    reader cannot find the constraint that breaks the code
    ([ADR 0009](adr/0009-a-comment-block-has-ten-lines-or-ends-with-a-pointer.md)).

`npm run lint` finds a part of the rules 2 and 7, and the rules 8, 9 and 13
(`scripts/eslint-comments.mjs`):

- **Rule 2:** a comment that has a form that tells history: "used to be",
  "used to sit", "used to have", "sat at", "previously", "formerly",
  "originally", "changed to", "before this change" or "was once". The list is
  short on purpose. "The path used to pick the parser" is not history, and
  the lint does not report it.
- **Rule 7:** a comment block that cites the same issue more than once.
  `#123` and `owner/repo#123` are two issues, as written.
- **Rule 8:** code in a `//` comment.
- **Rule 9:** a TODO, FIXME or XXX that has no issue.
- **Rule 13:** a comment block that has more than 10 lines of text, when its
  last line is not `See docs/….md`. A blank line, and a line with only `//`,
  `/**`, `*` or `*/`, is not a line of text. A link in the middle of the
  block does not count: the pointer is the last line.

`scripts/check.mjs` finds a part of the rules 11 and 12: a name between
backticks that is in no source file ([the rule checks](ci.md#the-rule-checks)).
A reviewer finds the other rules.

For the check, a name is one word with a `_` between two letters or digits,
or a capital letter after a small letter or a digit: `CACHE_LIMIT` or
`safeRegex`. The check does not read `npm ci`, `true` or `URL` as names. In
`Cache.get()`, it reads each part that is a name. Write a name from outside
the repository, for example an option of a library, with no backticks.

## In this repository

Put the text of this repository here, and each deviation from a rule above,
with its reason ([the rule](documentation.md#the-template-text-and-the-repository-text)).
The template has no text of its own.
