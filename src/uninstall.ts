import * as fs from 'fs';
import * as path from 'path';
import { mainJsPath, removePatch } from './patch';

// VS Code runs this with its own executable. On Windows the app folder is next to it or one level below.
const root = path.dirname(process.execPath);
let folders = [root];
try {
  folders = [root, ...fs.readdirSync(root).map(name => path.join(root, name))];
} catch {
}
// On macOS the executable is somewhere inside the app bundle, and the app folder is in Contents/Resources.
for (let folder = path.dirname(root); folder !== path.dirname(folder); folder = path.dirname(folder)) {
  folders.push(folder);
}

for (const folder of folders) {
  for (const resources of ['resources', 'Resources']) {
    const appRoot = path.join(folder, resources, 'app');
    try {
      if (fs.existsSync(mainJsPath(appRoot))) {
        removePatch(appRoot);
      }
    } catch {
    }
  }
}
