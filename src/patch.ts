import * as fs from 'fs';
import * as path from 'path';

const START = '/* acciblur-start */';
const END = '/* acciblur-end */';
const BLOCK = /\/\* acciblur-start \*\/[\s\S]*?\/\* acciblur-end \*\/\n?/g;

export function mainJsPath(appRoot: string): string {
  return path.join(appRoot, 'out', 'main.js');
}

function loader(runtimeUrl: string): string {
  return `${START}import(${JSON.stringify(runtimeUrl)}).catch(()=>{});${END}`;
}

export function removeLoader(source: string): string {
  return source.replace(BLOCK, '');
}

export function addLoader(source: string, runtimeUrl: string): string {
  const base = removeLoader(source);
  // The file ends with a "//# sourceMappingURL" line comment: the loader must start on its own line.
  return `${base}${base.endsWith('\n') ? '' : '\n'}${loader(runtimeUrl)}\n`;
}

export function isPatched(appRoot: string, runtimeUrl: string): boolean {
  return fs.readFileSync(mainJsPath(appRoot), 'utf8').includes(loader(runtimeUrl));
}

function rewrite(appRoot: string, transform: (source: string) => string): void {
  const file = mainJsPath(appRoot);
  const source = fs.readFileSync(file, 'utf8');
  const next = transform(source);
  if (next === source) {
    return;
  }
  // A half-written main.js stops VS Code from starting, so replace the file in one step.
  const temp = `${file}.acciblur-tmp`;
  fs.writeFileSync(temp, next);
  fs.renameSync(temp, file);
}

export function applyPatch(appRoot: string, runtimeUrl: string): void {
  rewrite(appRoot, source => addLoader(source, runtimeUrl));
}

export function removePatch(appRoot: string): void {
  rewrite(appRoot, removeLoader);
}
