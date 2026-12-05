import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import * as vscode from 'vscode';
import { buildCss, SURFACES, SurfaceName } from './css';
import { applyPatch, isPatched, removePatch } from './patch';

const MATERIALS = ['acrylic', 'mica', 'tabbed'];
const WINDOWS = process.platform === 'win32';
const BUILD = Number(os.release().split('.')[2]);
// The backdrop materials came with Windows 11 22H2. Windows 10 and macOS have one backdrop, so there is nothing to choose.
const HAS_MATERIALS = WINDOWS && BUILD >= 22621;
// Linux has no blur that works in every compositor, and Electron cannot make an open window see-through there.
// ponytail: the macOS path (setVibrancy in the runtime) has never run on a Mac. Add darwin here after a test on a Mac.
const CAN_BLUR = WINDOWS;
const WORKSPACE = vscode.ConfigurationTarget.Workspace;

let context: vscode.ExtensionContext;
let themeItem: vscode.StatusBarItem;
let blurItem: vscode.StatusBarItem | undefined;

export function activate(extensionContext: vscode.ExtensionContext): void {
  context = extensionContext;

  themeItem = vscode.window.createStatusBarItem('acciblur.theme', vscode.StatusBarAlignment.Right, 100);
  themeItem.name = 'AcciBlur: Project Theme';
  themeItem.command = 'acciblur.selectProjectTheme';

  if (CAN_BLUR) {
    blurItem = vscode.window.createStatusBarItem('acciblur.blur', vscode.StatusBarAlignment.Right, 99);
    blurItem.name = 'AcciBlur: Window Blur';
    blurItem.command = 'acciblur.blurMenu';
    blurItem.show();
  }

  context.subscriptions.push(
    themeItem,
    ...(blurItem ? [blurItem] : []),
    vscode.commands.registerCommand('acciblur.selectProjectTheme', selectProjectTheme),
    vscode.commands.registerCommand('acciblur.enableBlur', enableBlur),
    vscode.commands.registerCommand('acciblur.disableBlur', disableBlur),
    vscode.commands.registerCommand('acciblur.blurMenu', blurMenu),
    vscode.window.onDidChangeActiveColorTheme(refreshStatus),
    vscode.window.onDidChangeWindowState(refreshStatus),
    vscode.workspace.onDidChangeWorkspaceFolders(refreshStatus),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('acciblur.blur') && blurEnabled()) {
        report(syncRuntimeFiles);
      }
      refreshStatus();
    })
  );

  restoreBlurAfterUpdate();
  refreshStatus();
}

export function deactivate(): void {}

function refreshStatus(): void {
  if (vscode.workspace.workspaceFolders?.length) {
    const pinned = themeSetting().inspect<string>('workbench.colorTheme')?.workspaceValue !== undefined;
    themeItem.text = `$(paintcan) ${activeThemeName()}`;
    themeItem.tooltip = pinned
      ? 'Theme of this project. Click to change.'
      : 'Global theme. Click to pick a theme for this project.';
    themeItem.show();
  } else {
    themeItem.hide();
  }
  if (blurItem) {
    const enabled = blurEnabled();
    blurItem.text = enabled ? '$(eye) Blur' : '$(eye-closed) Blur';
    blurItem.tooltip = enabled ? 'Window blur is on. Click for options.' : 'Window blur is off. Click for options.';
  }
}

function themeSetting(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration();
}

function activeThemeName(): string {
  const settings = themeSetting();
  if (settings.get('window.autoDetectColorScheme') !== true) {
    return settings.get('workbench.colorTheme', '');
  }
  const kind = vscode.window.activeColorTheme.kind;
  const light = kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight;
  return settings.get(light ? 'workbench.preferredLightColorTheme' : 'workbench.preferredDarkColorTheme', '');
}

function themeItems(): vscode.QuickPickItem[] {
  const groups: Record<string, string[]> = { Light: [], Dark: [], 'High Contrast': [] };
  const seen = new Set<string>();
  for (const extension of vscode.extensions.all) {
    for (const theme of extension.packageJSON?.contributes?.themes ?? []) {
      const name = theme.id ?? theme.label;
      if (typeof name !== 'string' || seen.has(name)) {
        continue;
      }
      seen.add(name);
      const group = theme.uiTheme === 'vs' ? 'Light' : String(theme.uiTheme).startsWith('hc') ? 'High Contrast' : 'Dark';
      groups[group].push(name);
    }
  }
  return Object.entries(groups).flatMap(([group, names]) => [
    { label: group, kind: vscode.QuickPickItemKind.Separator },
    ...names.sort((a, b) => a.localeCompare(b)).map(label => ({ label }))
  ]);
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

// A preview writes workspace settings. If the user cancels, files that the preview created must go.
async function trackSettingsFile(): Promise<() => Promise<void>> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (vscode.workspace.workspaceFile || folders.length !== 1) {
    return async () => {};
  }
  const directory = vscode.Uri.joinPath(folders[0].uri, '.vscode');
  const file = vscode.Uri.joinPath(directory, 'settings.json');
  const hadDirectory = await exists(directory);
  const hadFile = await exists(file);
  return async () => {
    try {
      if (!hadFile && (await exists(file))) {
        await vscode.workspace.fs.delete(file);
      }
      if (!hadDirectory && (await vscode.workspace.fs.readDirectory(directory)).length === 0) {
        await vscode.workspace.fs.delete(directory);
      }
    } catch {
    }
  };
}

async function selectProjectTheme(): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) {
    vscode.window.showInformationMessage('AcciBlur: open a folder or workspace to give it its own theme.');
    return;
  }
  const settings = themeSetting();
  const previousTheme = settings.inspect<string>('workbench.colorTheme')?.workspaceValue;
  const previousAuto = settings.inspect<boolean>('window.autoDetectColorScheme')?.workspaceValue;
  const removeCreatedFiles = await trackSettingsFile();
  let shown = activeThemeName();

  const show = async (theme: string, pin: boolean) => {
    if (theme === shown && !pin) {
      return;
    }
    shown = theme;
    // A theme set for the workspace is ignored while the OS color scheme decides the theme.
    if (themeSetting().get('window.autoDetectColorScheme') === true) {
      await settings.update('window.autoDetectColorScheme', false, WORKSPACE);
    }
    await settings.update('workbench.colorTheme', theme, WORKSPACE);
  };

  const reset: vscode.QuickPickItem = { label: '$(discard) Use the global theme', alwaysShow: true };
  const themes = themeItems();
  const picker = vscode.window.createQuickPick();
  picker.placeholder = 'Color theme for this project (Up and Down keys to preview)';
  picker.matchOnDescription = true;
  picker.items = previousTheme === undefined ? themes : [reset, ...themes];
  picker.activeItems = themes.filter(item => item.label === shown && item.kind !== vscode.QuickPickItemKind.Separator);

  let timer: NodeJS.Timeout | undefined;
  let accepted = false;

  picker.onDidChangeActive(([item]) => {
    clearTimeout(timer);
    if (item && item !== reset) {
      timer = setTimeout(() => report(() => show(item.label, false)), 200);
    }
  });

  picker.onDidAccept(() => {
    const item = picker.activeItems[0];
    if (!item) {
      return;
    }
    accepted = true;
    clearTimeout(timer);
    picker.hide();
    report(async () => {
      if (item !== reset) {
        await show(item.label, true);
        return;
      }
      await settings.update('workbench.colorTheme', undefined, WORKSPACE);
      if (themeSetting().inspect<boolean>('window.autoDetectColorScheme')?.workspaceValue === false) {
        await settings.update('window.autoDetectColorScheme', undefined, WORKSPACE);
      }
    });
  });

  picker.onDidHide(() => {
    clearTimeout(timer);
    picker.dispose();
    if (accepted) {
      return;
    }
    report(async () => {
      await settings.update('workbench.colorTheme', previousTheme, WORKSPACE);
      await settings.update('window.autoDetectColorScheme', previousAuto, WORKSPACE);
      await removeCreatedFiles();
    });
  });

  picker.show();
}

function runtimeFile(name: string): string {
  return path.join(context.globalStorageUri.fsPath, name);
}

function runtimeUrl(): string {
  return pathToFileURL(runtimeFile('runtime.cjs')).href;
}

function blurEnabled(): boolean {
  try {
    return JSON.parse(fs.readFileSync(runtimeFile('config.json'), 'utf8')).enabled === true;
  } catch {
    return false;
  }
}

function writeIfChanged(file: string, content: string): void {
  try {
    if (fs.readFileSync(file, 'utf8') === content) {
      return;
    }
  } catch {
  }
  fs.writeFileSync(file, content);
}

function syncRuntimeFiles(enabled = blurEnabled()): void {
  const settings = vscode.workspace.getConfiguration('acciblur.blur');
  const general = settings.get('opacity', 60);
  const opacity = Object.fromEntries(
    SURFACES.map(name => [name, settings.get<number | null>(`${name}Opacity`) ?? general])
  ) as Record<SurfaceName, number>;
  const outline = settings.get<Partial<Record<SurfaceName, boolean>>>('outline', {});

  fs.mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
  writeIfChanged(runtimeFile('runtime.cjs'), fs.readFileSync(context.asAbsolutePath('runtime/runtime.cjs'), 'utf8'));
  writeIfChanged(
    runtimeFile('config.json'),
    JSON.stringify({ enabled, material: settings.get('material', 'acrylic'), css: buildCss(opacity, outline), opacity, outline })
  );
}

function blurProblem(): string | undefined {
  if (!CAN_BLUR) {
    return 'AcciBlur: window blur works on Windows only.';
  }
  // Windows 11 21H2 has no backdrop materials, and the accent blur of Windows 10 is not tested there.
  if (WINDOWS && BUILD >= 22000 && BUILD < 22621) {
    return 'AcciBlur: window blur does not work on Windows 11 21H2. Update Windows to 22H2 or newer.';
  }
  if (WINDOWS && vscode.workspace.getConfiguration('window').get('titleBarStyle') === 'native') {
    return 'AcciBlur: set "window.titleBarStyle" to "custom" first. Windows cannot blur a window with the native title bar.';
  }
  return undefined;
}

function describe(error: unknown): string {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EPERM' || code === 'EACCES') {
    return WINDOWS
      ? 'AcciBlur: cannot write to the VS Code install folder. Start VS Code as administrator once and run the command again.'
      : 'AcciBlur: cannot write to the VS Code application. Allow VS Code in System Settings > Privacy & Security > App Management and run the command again.';
  }
  return `AcciBlur: ${error instanceof Error ? error.message : String(error)}`;
}

function report(action: () => unknown): void {
  Promise.resolve()
    .then(action)
    .catch(error => vscode.window.showErrorMessage(describe(error)));
}

async function promptRestart(message: string): Promise<void> {
  const quit = 'Quit VS Code';
  if ((await vscode.window.showInformationMessage(message, quit)) === quit) {
    await vscode.commands.executeCommand('workbench.action.quit');
  }
}

async function enableBlur(): Promise<void> {
  const problem = blurProblem();
  if (problem) {
    vscode.window.showErrorMessage(problem);
    return;
  }
  try {
    const alreadyPatched = isPatched(vscode.env.appRoot, runtimeUrl());
    syncRuntimeFiles(true);
    applyPatch(vscode.env.appRoot, runtimeUrl());
    refreshStatus();
    if (!alreadyPatched) {
      await promptRestart('AcciBlur: blur is installed. Close all VS Code windows and start VS Code again to see it.');
    }
  } catch (error) {
    vscode.window.showErrorMessage(describe(error));
  }
}

async function disableBlur(): Promise<void> {
  try {
    syncRuntimeFiles(false);
    removePatch(vscode.env.appRoot);
    refreshStatus();
    vscode.window.showInformationMessage('AcciBlur: blur is off and the VS Code files are restored.');
  } catch (error) {
    vscode.window.showErrorMessage(describe(error));
  }
}

// Every VS Code update installs a clean copy of main.js, so the loader has to be added again.
function restoreBlurAfterUpdate(): void {
  if (!blurEnabled()) {
    return;
  }
  try {
    syncRuntimeFiles();
    if (!isPatched(vscode.env.appRoot, runtimeUrl())) {
      applyPatch(vscode.env.appRoot, runtimeUrl());
      void promptRestart('AcciBlur: VS Code was updated. Close all VS Code windows and start VS Code again to bring the blur back.');
    }
  } catch (error) {
    vscode.window.showWarningMessage(describe(error));
  }
}

async function blurMenu(): Promise<void> {
  const settings = vscode.workspace.getConfiguration('acciblur.blur');
  const toggle: vscode.QuickPickItem = {
    label: blurEnabled() ? '$(eye-closed) Disable window blur' : '$(eye) Enable window blur'
  };
  const openSettings: vscode.QuickPickItem = { label: '$(settings-gear) Opacity settings' };
  const current = settings.get('material', 'acrylic');
  const pick = await vscode.window.showQuickPick(
    [
      toggle,
      ...(HAS_MATERIALS
        ? [
            { label: 'Material', kind: vscode.QuickPickItemKind.Separator },
            ...MATERIALS.map(label => ({ label, description: label === current ? 'current' : undefined }))
          ]
        : []),
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      openSettings
    ],
    { placeHolder: 'AcciBlur window blur' }
  );
  if (pick === toggle) {
    await (blurEnabled() ? disableBlur() : enableBlur());
  } else if (pick === openSettings) {
    await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${context.extension.id}`);
  } else if (pick) {
    await settings.update('material', pick.label, vscode.ConfigurationTarget.Global);
  }
}
