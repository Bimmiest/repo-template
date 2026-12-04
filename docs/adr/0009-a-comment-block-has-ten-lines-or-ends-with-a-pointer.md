# 0009. A comment block has ten lines, or ends with a pointer

- **Status:** Accepted
- **Date:** 2026-12-04
- **Issue:** #103

## Context

A review of propslab, propslab-engine and the MCP server on 2026-12-02 found
functions where the comment is longer than the code: 19 lines above
`runEvalStanza`, 20 above `applyTimestampFields`, and 16 above the 8 lines of
`ianaWallClockToEpoch`. Each comment gives a reason, so each one obeys rule 1.
The problem is the sum. When each function has a paragraph, a reader cannot
find the constraint that breaks the code. No rule gave a maximum, and rule 5
keeps the quantity of comments where it is. A coding agent obeys a number
better than "do not write too much".

Some long comments are correct: a rule from a specification with three cases
needs the three cases. Thus a limit needs a way out that a reader can see, and
not a per-line disable.

The operator accepted a limit with a lint rule on 2026-12-02, and asked for N
from a measurement. On 2026-12-04, the comment blocks of the five repositories
that have this lint (repo-template, propslab, propslab-engine, propslab-sb and
propslab-ent) were measured on `main`:

| Repository | Blocks | 50% have at most | 95% have at most | More than 10 lines |
|---|---|---|---|---|
| propslab | 3023 | 1 line | 8 lines | 79 |
| propslab-engine | 2757 | 2 lines | 8 lines | 69 |
| propslab-sb | 629 | 1 line | 7 lines | 9 |
| propslab-ent | 17452 | 3 lines | 13 lines | 1510 |
| repo-template | 257 | 1 line | 9 lines | 10 |

In propslab-ent, 724 of the 1510 long blocks already have a link to `docs/` or
to an ADR, in the middle of the text. Across the five repositories, 2 long
blocks end with a pointer, as rule 2 shows it.

## Decision

1. **A comment block has a maximum of 10 lines of text.** A block is one
   `/* */` comment, or a run of `//` comments on consecutive lines. A blank
   line, and a line with only `//`, `/**`, `*` or `*/`, is not a line of text.
2. **The way out is a pointer on the last line:** `See docs/….md`, a section
   of it, or the same path in a URL. The reason goes in `docs/` or an ADR. A
   link in the middle of the block does not count.
3. **`comments/max-lines` in `scripts/eslint-comments.mjs` holds the rule.**
   `MAX_LINES` is the limit.
4. **The blocks that are too long today go into the lint allowlist**, by
   file. The counts only fall.

## Consequences

- Ten lines is above what 95% of the blocks in propslab and the engine use,
  and below each of the three comments that the review found.
- A link in the middle of a long block does not let it pass. Otherwise the 724
  long blocks of propslab-ent that cite an ADR would pass with no change.
- Each repository that takes the rule gets an allowlist entry for each file
  with a long block: 9 files here, 69 in propslab, 62 in the engine, 7 in
  propslab-sb and 644 in propslab-ent. The allowlist hides no new long block,
  because the lint-allowlist check fails when a count rises.
- Some files with long blocks are files that the template sync copies. A
  repository that takes them lists them in its allowlist until the template
  makes the blocks shorter.
- A TSDoc comment counts like any other block. An export whose contract needs
  more than 10 lines has a contract that is too large, or a reason that goes
  in `docs/`.
