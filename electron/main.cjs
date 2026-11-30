// Nila Chit desktop app = the office PC server + a window.
// It starts the local server (port 4173) over one database file, data\nila-chit.db, so the desktop
// window, browsers on this PC and devices on the office Wi-Fi all share the same data.
const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

const PORT = Number(process.env.PORT) || 4173;
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
let running = null; // { store, app }

// Windows: group the taskbar button and use our icon under this app id.
if (process.platform === 'win32') app.setAppUserModelId('in.nilachit.app');

/**
 * First start only: the desktop window used to keep its data in its own browser storage at
 * http://localhost:5173. Read it there (on a blank page, never the app itself) and move it into the
 * shared database. A JSON copy is written to data\ first; the old storage is left untouched.
 */
async function moveOldDesktopData(store) {
  const marker = path.join(DATA_DIR, '.moved-desktop-data');
  const oldDir = path.join(app.getPath('userData'), 'IndexedDB', 'http_localhost_5173.indexeddb.leveldb');
  if (!store.isEmpty() || fs.existsSync(marker) || !fs.existsSync(oldDir)) return null;

  const blank = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><meta charset="utf-8"><title>Moving data</title>');
  });
  try {
    await new Promise((ok, fail) => {
      blank.once('error', fail);
      blank.listen(5173, '127.0.0.1', ok);
    });
  } catch {
    return { error: 'Port 5173 is in use by another program, so the old desktop data could not be read. Close it (for example "npm run web") and start Nila Chit again.' };
  }

  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false } });
  try {
    await win.loadURL('http://localhost:5173/');
    const result = await win.webContents.executeJavaScript(`(async () => {
      const db = await new Promise((ok) => {
        const r = indexedDB.open('chit-fund');
        r.onupgradeneeded = () => r.transaction.abort(); // nothing stored here: do not create it
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ok(null);
      });
      if (!db) return null;
      const tables = {};
      for (const name of db.objectStoreNames) {
        tables[name] = await new Promise((ok, fail) => {
          const q = db.transaction(name, 'readonly').objectStore(name).getAll();
          q.onsuccess = () => ok(q.result);
          q.onerror = () => fail(q.error);
        });
      }
      for (const a of tables.attachments || []) {
        if (a.blob instanceof Blob) {
          const bytes = new Uint8Array(await a.blob.arrayBuffer());
          let s = '';
          for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          a.blob = { __blob: btoa(s), type: a.blob.type };
        }
      }
      const version = db.version;
      db.close();
      return { version, tables };
    })()`);
    if (!result || !result.tables) return null;
    const counts = Object.fromEntries(Object.entries(result.tables).map(([k, v]) => [k, v.length]));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total === 0) return null;

    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const copy = path.join(DATA_DIR, `desktop-data-before-shared-db-${stamp}.json`);
    fs.writeFileSync(copy, JSON.stringify({ format: 'chit-fund-backup', version: 1, exportedAt: new Date().toISOString(), databaseVersion: result.version, counts, tables: result.tables }));
    store.runOps([{ op: 'restore', tables: result.tables }]);
    fs.writeFileSync(marker, `Moved on ${new Date().toISOString()}\n${JSON.stringify(counts)}\nCopy: ${copy}\n`);
    return { counts, copy };
  } finally {
    win.destroy();
    blank.close();
  }
}

async function startServer() {
  const { startServer: start } = await import(pathToFileURL(path.join(ROOT, 'server', 'index.mjs')).href);
  return start({ port: PORT, host: '::' }); // all addresses; the server only accepts this PC and private networks
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    title: 'Nila Chit',
    icon: path.join(ROOT, 'build', 'icon.ico'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.removeMenu();
  // WhatsApp (wa.me), email and phone links open in WhatsApp Desktop / the normal browser / mail app,
  // never inside a new Nila Chit window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:|sms:|tel:)/i.test(url) && !url.startsWith(`http://localhost:${PORT}`)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (/^(mailto:|sms:|tel:)/i.test(url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  // Log the desktop window in without the password (it runs on the office PC itself).
  const s = running.app.desktopSession();
  if (s) {
    await session.defaultSession.cookies.set({
      url: `http://localhost:${PORT}`,
      name: running.app.cookieName,
      value: s.token,
      httpOnly: true,
      sameSite: 'strict',
      expirationDate: Math.floor(Date.now() / 1000) + s.maxAge,
    });
  }
  await win.loadURL(`http://localhost:${PORT}/`);
}

/**
 * Receipt PDF from the page: saved in Downloads\Nila Chit receipts, then shown selected in File Explorer
 * so it can be dragged into the WhatsApp chat. Only the app's own page may ask.
 */
ipcMain.handle('receipt:save', async (event, fileName, bytes) => {
  const from = event.senderFrame?.url ?? '';
  if (!from.startsWith(`http://localhost:${PORT}/`)) throw new Error('Not allowed');
  const data = Buffer.from(bytes);
  if (data.length === 0 || data.length > 20 * 1024 * 1024 || data.subarray(0, 4).toString() !== '%PDF') throw new Error('Not a PDF');
  const safe = (String(fileName).replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/^\.+/, '').slice(0, 120) || 'receipt') .replace(/(\.pdf)?$/i, '.pdf');
  const dir = path.join(app.getPath('downloads'), 'Nila Chit receipts');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, safe);
  fs.writeFileSync(file, data);
  shell.showItemInFolder(file);
  return file;
});

app.whenReady().then(async () => {
  try {
    running = await startServer();
  } catch (e) {
    const busy = e && e.code === 'EADDRINUSE';
    dialog.showErrorBox(
      'Nila Chit could not start',
      busy
        ? `Port ${PORT} is already in use. Another Nila Chit server may be running (for example "npm run server" or "npm run web:prod"). Close it and start Nila Chit again.`
        : String((e && e.stack) || e),
    );
    app.quit();
    return;
  }

  try {
    const moved = await moveOldDesktopData(running.store);
    if (moved && moved.counts) {
      const c = moved.counts;
      dialog.showMessageBox({
        type: 'info',
        title: 'Your data was moved',
        message: 'Your existing data is now in the shared database on this PC.',
        detail: `${c.groups || 0} groups, ${c.contacts || 0} contacts, ${c.members || 0} members, ${c.payments || 0} payments, ${c.payouts || 0} payouts, ${c.attachments || 0} attached files.\n\nA copy was saved to:\n${moved.copy}`,
      });
    } else if (moved && moved.error) {
      dialog.showMessageBox({ type: 'warning', title: 'Old data not moved', message: moved.error });
    }
  } catch (e) {
    dialog.showMessageBox({ type: 'warning', title: 'Old data not moved', message: 'The old desktop data could not be read. Nothing was changed.', detail: String(e) });
  }

  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (running) {
    running.app.close();
    running.store.close();
  }
});
