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

// Runs inside a webview document. A webview is another frame, so the window CSS does not reach it.
// VS Code gives a webview the theme colors as inline variables on the root element.
function styleWebview(settings) {
  const state = (window.acciblur ??= { sheet: new CSSStyleSheet() });
  state.observer?.disconnect();
  const update = () => {
    const root = document.documentElement;
    const rules = [];
    if (settings && root) {
      const color = name => root.style.getPropertyValue(`--vscode-${name}`);
      for (const [name, percent] of Object.entries(settings.colors)) {
        if (color(name)) {
          rules.push(`--vscode-${name}:color-mix(in srgb,${color(name)} ${percent}%,transparent)!important`);
        }
      }
      if (settings.outline && color(settings.outline)) {
        rules.push(`-webkit-text-stroke:2px ${color(settings.outline)}`, 'paint-order:stroke fill');
      }
      // VS Code replaces the root element on each content load and rewrites the variables on each theme change.
      state.observer.observe(document, { childList: true });
      state.observer.observe(root, { attributes: true, attributeFilter: ['style'] });
    }
    state.sheet.replaceSync(`:root{${rules.join(';')}}`);
    if (!document.adoptedStyleSheets.includes(state.sheet)) {
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, state.sheet];
    }
  };
  state.observer = new MutationObserver(update);
  update();
}

function webviewSettings(frame) {
  const { sideBar, editor, panel } = config.opacity;
  // A view lies on a side bar or on the panel, an editor lies on the editor area.
  // That surface has its tint already, so the webview must not add the same tint again.
  const view = [frame.url, frame.parent?.url].some(url => url?.includes('purpose=webviewView'));
  // The text outline of a webview follows the switch of the surface under it.
  const outline = name => config.outline?.[name] === true && `${name}-background`;
  return view
    ? { outline: outline('sideBar'), colors: { 'sideBar-background': 0, 'panel-background': 0, 'editor-background': editor } }
    : { outline: outline('editor'), colors: { 'editor-background': 0, 'sideBar-background': sideBar, 'panel-background': panel } };
}

function applyToFrame(win, frame) {
  try {
    if (!frame.url.startsWith('vscode-webview://')) {
      return;
    }
    const settings = isActive(win) && config.opacity ? webviewSettings(frame) : null;
    frame.executeJavaScript(`(${styleWebview})(${JSON.stringify(settings)})`).catch(() => {});
  } catch {
    // The frame is gone.
  }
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
  for (const frame of win.webContents.mainFrame.framesInSubtree) {
    applyToFrame(win, frame);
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
  win.webContents.on('frame-created', (_event, { frame }) => {
    frame?.on('dom-ready', () => applyToFrame(win, frame));
  });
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
