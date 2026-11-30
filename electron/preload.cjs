// Small, safe bridge from the Nila Chit window to the desktop app (no Node access for the page).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nilaDesktop', {
  /** Saves a receipt PDF in Downloads\\Nila Chit receipts and shows it selected in File Explorer. Returns the file path. */
  saveReceipt: (fileName, bytes) => ipcRenderer.invoke('receipt:save', String(fileName), bytes),
});
