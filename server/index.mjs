// `npm run server`: the office PC server without the desktop window.
// Serves the built app (dist/) and the shared database on port 4173 to this PC and the office Wi-Fi.

import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { createAppServer, lanUrls } from './http.mjs';
import { startAutoBackups } from './backups.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const projectDir = resolve(here, '..');
export const defaultDbPath = process.env.NILA_CHIT_DB || join(projectDir, 'data', 'nila-chit.db');

export async function startServer({ dbPath = defaultDbPath, port = Number(process.env.PORT) || 4173, host = '0.0.0.0', distDir = join(projectDir, 'dist') } = {}) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const store = openStore(dbPath);
  importReceiverSignature(store, dirname(dbPath));
  // A copy of the whole database every day, and before every restore (data\backups).
  const backups = startAutoBackups(store, join(dirname(dbPath), 'backups'));
  const app = createAppServer({ store, distDir, port, host, dbPath, backups });
  await app.listen();
  return { store, app, port, dbPath };
}

/**
 * A signature placed in the data folder as receiver-sign.png is put into Settings once (it is then
 * printed on receipts and can be changed in Settings). The file is renamed so it is not used again.
 */
export function importReceiverSignature(store, dataDir) {
  const file = join(dataDir, 'receiver-sign.png');
  if (!existsSync(file)) return false;
  const company = store.snapshot().tables.settings.find((s) => s.key === 'company') ?? { key: 'company', name: '', address: '', phone: '' };
  if (!company.receiverSignature) {
    store.runOps([{ op: 'put', table: 'settings', row: { ...company, receiverSignature: `data:image/png;base64,${readFileSync(file).toString('base64')}` } }]);
  }
  renameSync(file, join(dataDir, `receiver-sign.imported-${Date.now()}.png`));
  return true;
}

// Run directly
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { port, dbPath, store } = await startServer();
  console.log(`Nila Chit server is running.`);
  console.log(`  Data file: ${dbPath}`);
  console.log(`  On this PC:   http://localhost:${port}/`);
  for (const u of lanUrls(port)) console.log(`  Office Wi-Fi: ${u}`);
  if (!store.hasAdmin()) console.log('  First time: open http://localhost:' + port + '/ on this PC to set the admin password.');
}
