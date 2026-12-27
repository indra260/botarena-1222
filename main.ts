// BotArena hand-in (Node 22, standard library only).
// Copies the static app under game/ and its screenshots beside this
// file into the output directory, then writes the dossier the judge
// reads with the vendored make.fun library. Outside the grader,
// MAKEFUN_OUTPUT_DIR stands in for /output. Both grader runs must
// write identical bytes, so nothing here reads a clock, a random
// source, or the network — the same determinism the app itself keeps.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}
if (!existsSync(join(out, 'game', 'index.html'))) {
  throw new Error('botarena: game/index.html missing from output');
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
console.log('botarena: game, screenshots and dossier written');
