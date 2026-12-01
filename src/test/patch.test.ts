import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCss, SURFACES, SurfaceName } from '../css';
import { addLoader, removeLoader } from '../patch';

const URL = 'file:///C:/x/runtime.cjs';

test('loader starts on its own line after a trailing line comment', () => {
  const patched = addLoader('code();\n//# sourceMappingURL=x.map', URL);
  assert.ok(patched.includes('x.map\n/* acciblur-start */import("file:///C:/x/runtime.cjs")'));
});

test('patching is idempotent and removal restores the source', () => {
  const source = 'code();\n//# sourceMappingURL=x.map\n';
  const once = addLoader(source, URL);
  assert.equal(addLoader(once, URL), once);
  assert.equal(removeLoader(once), source);
  assert.equal(addLoader(once, 'file:///C:/y/runtime.cjs').match(/acciblur-start/g)?.length, 1);
});

test('css tints every surface and clamps opacity', () => {
  const opacity = Object.fromEntries(SURFACES.map(name => [name, 40])) as Record<SurfaceName, number>;
  opacity.sideBar = 250;
  opacity.panel = -5;
  const css = buildCss(opacity, { editor: true });
  assert.ok(css.includes('-webkit-text-stroke:2px var(--vscode-editor-background)'));
  assert.ok(css.includes('-webkit-text-stroke:0 var(--vscode-statusBar-background)'));
  assert.ok(css.includes('var(--vscode-editor-background) 40%'));
  assert.ok(css.includes('var(--vscode-sideBar-background) 100%'));
  assert.ok(css.includes('var(--vscode-panel-background) 0%'));
  assert.equal(css.split('{').length, css.split('}').length);
});
