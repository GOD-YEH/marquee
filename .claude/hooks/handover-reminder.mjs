// Stop hook (see .claude/settings.json). When the repo has changes that HANDOVER.md doesn't cover
// yet, it asks Claude to update HANDOVER.md and CHANGELOG.md before finishing, as CLAUDE.md says.
// "Changes" are uncommitted files, plus commits on this branch since the last one that touched
// HANDOVER.md. It asks once per stop, and stays quiet outside a git checkout. Plain Node, so it
// runs the same on macOS and Windows.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const DOCS = new Set(['HANDOVER.md', 'CHANGELOG.md']);
const NOISE = /(^|\/)\.DS_Store$/;

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  // No or unreadable input: carry on with the defaults.
}
// Claude is already carrying on because of this reminder, so let it stop this time.
if (input.stop_hook_active) process.exit(0);

function git(cwd, ...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

const root = git(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd(), 'rev-parse', '--show-toplevel')?.trim();
if (!root) process.exit(0);

// Uncommitted files, relative to the repo root. With -z a rename is followed by its old path.
const dirty = [];
const entries = (git(root, 'status', '--porcelain', '-z', '--untracked-files=all') ?? '').split('\0');
for (let i = 0; i < entries.length; i++) {
  if (!entries[i]) continue;
  const xy = entries[i].slice(0, 2);
  dirty.push(entries[i].slice(3));
  if (xy.includes('R') || xy.includes('C')) i++;
}
if (dirty.includes('HANDOVER.md')) process.exit(0);

// Files committed on this branch (since it left main) after the last commit that touched HANDOVER.md.
const committed = [];
const main = ['origin/main', 'main'].find((ref) => git(root, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`));
const base = main && git(root, 'merge-base', 'HEAD', main)?.trim();
if (base) {
  const log = git(root, 'log', '--format=%x00%H', '--name-only', `${base}..HEAD`) ?? '';
  for (const commit of log.split('\0')) {
    const files = commit.split('\n').slice(1).filter(Boolean);
    if (files.includes('HANDOVER.md')) break;
    committed.push(...files);
  }
}

const work = [...new Set([...dirty, ...committed])].filter((f) => !DOCS.has(f) && !NOISE.test(f));
if (!work.length) process.exit(0);

const named = work.slice(0, 5).join(', ') + (work.length > 5 ? ` and ${work.length - 5} more` : '');
process.stdout.write(
  JSON.stringify({
    decision: 'block',
    reason:
      `HANDOVER.md doesn't cover the latest changes yet (${named}). Before you finish, update it as CLAUDE.md says: ` +
      `where things stand, open work, what's left to check on Windows, and a dated line in the session log. ` +
      `Add anything someone using the app would notice to CHANGELOG.md under Unreleased. ` +
      `If these changes don't belong there (scratch files, say), say so in one line and stop.`,
  }),
);
