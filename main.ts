// Token launch radar entrypoint (Node 22, standard library only).
//
// What happens here, in order:
//   1. Locate the sealed snapshot (--input <file|dir>, default /input/snapshot.json).
//   2. Score every pre-token protocol with the calibrated model in lib/model.ts.
//   3. Refuse to ship a board the gate would reject (boardIssue must come back null).
//   4. Emit board.json and the dashboard's data.js into the output directory.
//   5. Copy the static dashboard and the three screenshots next to them.
//   6. Write dossier.json last, because the scorer rebuilds it from the output
//      directory and compares bytes — anything written after it would drift.
//
// Local runs point MAKEFUN_OUTPUT_DIR at a scratch folder instead of /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));

// Caps mirrored from the scorer's gate: the text cap trims dossier text,
// the screenshot caps bound how many images (and how large) may ship.
const DOSSIER_TEXT_CAP = 65_536;
const SCREENSHOT_LIMITS = { max: 4, max_bytes: 524_288 };
const SAFE_IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/** Read a `--name value` or `--name=value` flag, falling back when absent. */
function flag(name: string, fallback: string): string {
  const argv = process.argv;
  const spaced = argv.indexOf(`--${name}`);
  if (spaced >= 0 && spaced + 1 < argv.length) return argv[spaced + 1]!;
  const joined = argv.find((a) => a.startsWith(`--${name}=`));
  return joined === undefined ? fallback : joined.slice(name.length + 3);
}

// --- 1. Find the snapshot -------------------------------------------------
const inputArg = flag('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  fail(`no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// --- 2+3. Score, then gate-check the board before writing anything --------
const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const gateIssue = boardIssue(board, snapshot);
if (gateIssue !== null) {
  fail(`the model wrote a board the gate refuses: ${gateIssue}`, 1);
}

// --- 4. Board data for the judges and for the page ------------------------
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

// --- 5. Static assets: dashboard files and screenshots --------------------
/** Copy a directory's plain files (dotfiles skipped); returns the names copied. */
function copyPlainFiles(fromDir: string, toDir: string): string[] {
  if (!existsSync(fromDir)) return [];
  mkdirSync(toDir, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(fromDir)) {
    if (name.startsWith('.')) continue;
    const source = join(fromDir, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(toDir, name));
    names.push(name);
  }
  return names;
}

copyPlainFiles(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
const shotNames = copyPlainFiles(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
if (shotNames.length < 3) {
  fail(`screenshots/ holds ${shotNames.length} image${shotNames.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`, 1);
}
for (const name of shotNames) {
  if (!SAFE_IMAGE_NAME.test(name)) {
    fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
  }
}

// --- 6. Dossier last, then a one-glance summary ---------------------------
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, {
    text_max_bytes: DOSSIER_TEXT_CAP,
    screenshots: SCREENSHOT_LIMITS,
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')} (3 files), ${join(outDir, 'screenshots')} (${shotNames.length} images) and ${join(outDir, 'dossier.json')}\n`,
);
