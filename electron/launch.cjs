const proc = require('node:child_process');
const electron = require('electron');

// Ensure Antigravity/VS Code environment variables do not cause Electron to run as plain Node.js
delete process.env.ELECTRON_RUN_AS_NODE;

const child = proc.spawn(electron, ['.'], { stdio: 'inherit', windowsHide: false });
child.on('close', (code) => {
  process.exit(code ?? 0);
});
