export const SURFACES = ['titleBar', 'activityBar', 'sideBar', 'editor', 'tabs', 'panel', 'statusBar'] as const;
export type SurfaceName = (typeof SURFACES)[number];

const W = '.monaco-workbench';

const TINTED: Record<SurfaceName, { color: string; selectors: string[] }> = {
  titleBar: { color: 'titleBar-activeBackground', selectors: ['.part.titlebar'] },
  activityBar: { color: 'activityBar-background', selectors: ['.part.activitybar'] },
  sideBar: { color: 'sideBar-background', selectors: ['.part.sidebar', '.part.auxiliarybar'] },
  editor: {
    color: 'editor-background',
    selectors: [
      '.part.editor .editor-container',
      '.part.editor .monaco-breadcrumbs',
      '.part.editor .editor-group-container.empty',
      '.part.editor .tab.active'
    ]
  },
  tabs: { color: 'editorGroupHeader-tabsBackground', selectors: ['.part.editor .tabs-and-actions-container'] },
  panel: { color: 'panel-background', selectors: ['.part.panel'] },
  statusBar: { color: 'statusBar-background', selectors: ['.part.statusbar'] }
};

// Layers that sit between a tinted surface and the window. Each one has to be see-through.
const CLEARED = [
  '.part.editor',
  '.part.editor > .content',
  '.part.editor .editor-group-container > .title',
  '.part.editor .tab:not(.active)',
  '.part .composite.title',
  '.part .pane',
  '.part .pane-header',
  '.part .monaco-list-rows',
  '.part .monaco-editor',
  '.part .monaco-editor .margin',
  '.part .monaco-editor-background',
  '.part .minimap',
  '.part .sticky-widget > *',
  '.part .tabs-list-container',
  // Only the DOM terminal renderer has .xterm-rows. The GPU renderer paints an opaque canvas, so it stays solid.
  '.part .terminal-outer-container:has(.xterm-rows)',
  '.part .xterm:has(.xterm-rows)',
  '.part .xterm:has(.xterm-rows) .xterm-scrollable-element',
  '.part .xterm:has(.xterm-rows) .xterm-viewport'
];

function scoped(selectors: string[]): string {
  return selectors.map(selector => `${W} ${selector}`).join(',');
}

function percent(value: number): number {
  return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 100));
}

export function buildCss(
  opacity: Record<SurfaceName, number>,
  outline: Partial<Record<SurfaceName, boolean>> = {}
): string {
  const rules = [
    `html,body,${W},${W}>.monaco-grid-view{background:transparent!important}`,
    `${scoped(CLEARED)}{background:transparent!important}`
  ];
  for (const name of SURFACES) {
    const { color, selectors } = TINTED[name];
    const theme = `var(--vscode-${color})`;
    // The optional text outline has the theme color of its surface. It cannot be seen over a backdrop
    // of that color. Over a backdrop of the opposite brightness it keeps the text readable.
    // The outline is inherited, so a surface without it needs width 0 to stop the outline of its parent.
    const width = outline[name] ? '2px' : '0';
    rules.push(
      `${scoped(selectors)}{background:color-mix(in srgb,${theme} ${percent(opacity[name])}%,transparent)!important;-webkit-text-stroke:${width} ${theme};paint-order:stroke fill}`
    );
  }
  // VS Code leaves a gap under the floating cards and none above them. The title bar gives up the same gap.
  rules.push(
    `${W}.floating-panels .part.titlebar{height:calc(100% - var(--modern-ui-floating-card-statusbar-margin,0px))!important}`
  );
  const editor = Math.max(percent(opacity.editor), 25);
  // The minimap paints an opaque canvas, so the whole element fades instead of its background.
  rules.push(`${W} .part .minimap{opacity:${editor / 100}!important}`);
  // Sticky scroll lies over code, so it blurs the lines under it to stay readable.
  rules.push(
    `${W} .part .sticky-widget{background:color-mix(in srgb,var(--vscode-editorStickyScroll-background) ${editor}%,transparent)!important;backdrop-filter:blur(14px)!important}`
  );
  return rules.join('\n');
}
