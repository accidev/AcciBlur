import * as fs from 'fs';
import * as path from 'path';
import { mainJsPath, removePatch } from './patch';

// VS Code runs this with its own executable. The app folder is next to it or one level below.
const root = path.dirname(process.execPath);
let folders = [root];
try {
  folders = [root, ...fs.readdirSync(root).map(name => path.join(root, name))];
} catch {
}

for (const folder of folders) {
  const appRoot = path.join(folder, 'resources', 'app');
  try {
    if (fs.existsSync(mainJsPath(appRoot))) {
      removePatch(appRoot);
    }
  } catch {
  }
}
