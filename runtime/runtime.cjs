const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const configPath = path.join(__dirname, 'config.json');
const TRANSPARENT = '#00000000';
const windows = new Map();
let config = { enabled: false };

function readConfig() {
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch {
    config = { enabled: false };
  }
}

function isWorkbench(win) {
  return win.webContents.getURL().includes('/workbench/workbench.html');
}

function isActive(win) {
  return config.enabled === true && isWorkbench(win);
}

async function apply(win) {
  if (win.isDestroyed()) {
    return;
  }
  const state = windows.get(win);
  if (state.cssKey) {
    await win.webContents.removeInsertedCSS(state.cssKey).catch(() => {});
    state.cssKey = undefined;
  }
  if (win.isDestroyed()) {
    return;
  }
  if (!isActive(win)) {
    if (state.blurred) {
      state.blurred = false;
      win.setBackgroundMaterial('none');
      state.setBackgroundColor(state.color);
    }
    return;
  }
  state.blurred = true;
  win.setBackgroundMaterial(config.material);
  state.setBackgroundColor(TRANSPARENT);
  try {
    state.setTitleBarOverlay({ color: TRANSPARENT });
  } catch {
  }
  state.cssKey = await win.webContents.insertCSS(config.css || '', { cssOrigin: 'user' });
}

function schedule(win) {
  const state = windows.get(win);
  if (state) {
    state.queue = state.queue.then(() => apply(win)).catch(error => console.error('[AcciBlur]', error));
  }
}

function track(win) {
  if (windows.has(win)) {
    return;
  }
  const state = {
    queue: Promise.resolve(),
    cssKey: undefined,
    blurred: false,
    color: win.getBackgroundColor(),
    setBackgroundColor: win.setBackgroundColor.bind(win),
    setTitleBarOverlay: win.setTitleBarOverlay.bind(win)
  };
  windows.set(win, state);

  // VS Code repaints the window background and the caption buttons strip on every theme change.
  win.setBackgroundColor = color => {
    state.color = color;
    state.setBackgroundColor(state.blurred ? TRANSPARENT : color);
  };
  win.setTitleBarOverlay = overlay => {
    state.setTitleBarOverlay(state.blurred ? { ...overlay, color: TRANSPARENT } : overlay);
  };

  win.webContents.on('dom-ready', () => schedule(win));
  win.on('closed', () => windows.delete(win));
  schedule(win);
}

readConfig();
// ponytail: polls the config file, switch to fs.watch if the 300 ms delay matters.
fs.watchFile(configPath, { interval: 300 }, () => {
  readConfig();
  for (const win of windows.keys()) {
    schedule(win);
  }
});
app.on('browser-window-created', (_event, win) => track(win));
for (const win of BrowserWindow.getAllWindows()) {
  track(win);
}
