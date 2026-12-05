# AcciBlur

Window blur for VS Code on Windows 10 and 11, with acrylic and mica on Windows 11, plus a color theme per project.

![VS Code with acrylic blur and the Dark Modern theme. The desktop shows through the side bar, the editor and the Claude Code chat panel.](images/screenshots/screen1.png)

## Features

- **Window blur.** The desktop shows through the VS Code window. Windows 11 has three backdrops: `acrylic`, `mica` and `tabbed`. Windows 10 has one blur.
- **Opacity per surface.** Set how see-through the title bar, activity bar, side bars, editor, tab strip, panel and status bar are. Changes apply at once, without a restart.
- **Works with any color theme.** The tint comes from the colors of the active theme.
- **Readable text.** An optional text outline in the theme color keeps text readable when a bright window is behind a dark theme. Turn it on separately for each surface.
- **See-through extension panels.** Webviews that use the theme colors, such as chat panels, get the same blur.
- **Theme per project.** Click the theme name in the status bar, move through the list to preview, press Enter. The project keeps its theme; other windows keep theirs.

![A second project with the Monokai theme. The blur takes its tint from the new theme.](images/screenshots/screen2.png)

## Requirements

- Window blur: Windows 10, or Windows 11 22H2 or newer, and the custom title bar (`"window.titleBarStyle": "custom"`, the default).
- Theme per project: any platform.

## Usage

| Command | What it does |
| --- | --- |
| `AcciBlur: Select Project Theme` | Pick a color theme for the open folder or workspace. When the project already has its own theme, the first item returns it to the global theme. |
| `AcciBlur: Enable Window Blur` | Install the blur. VS Code must be closed and started again once. |
| `AcciBlur: Disable Window Blur` | Turn the blur off and restore the VS Code files. |
| `AcciBlur: Window Blur Options` | Toggle the blur, switch the material (Windows 11), open the settings. |

The two status bar items on the right run `Select Project Theme` (the theme name) and `Window Blur Options` (`Blur`).

The project theme is stored in the workspace settings (`.vscode/settings.json` or the `.code-workspace` file) as `workbench.colorTheme`.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `acciblur.blur.material` | `acrylic` | Backdrop material on Windows 11: `acrylic`, `mica` or `tabbed`. Windows 10 ignores it. |
| `acciblur.blur.opacity` | `60` | How much of the theme color covers the blur, 0 to 100. |
| `acciblur.blur.titleBarOpacity` | empty | Opacity of the title bar. Empty uses the general opacity. |
| `acciblur.blur.activityBarOpacity` | empty | Opacity of the activity bar. |
| `acciblur.blur.sideBarOpacity` | empty | Opacity of the primary and secondary side bars. |
| `acciblur.blur.editorOpacity` | empty | Opacity of the editor area. |
| `acciblur.blur.tabsOpacity` | empty | Opacity of the editor tab strip. |
| `acciblur.blur.panelOpacity` | empty | Opacity of the bottom panel. |
| `acciblur.blur.statusBarOpacity` | empty | Opacity of the status bar. |
| `acciblur.blur.outline` | all off | Text outline for each surface. Turn it on where a surface is very see-through. |

## How the blur works

**The blur modifies one file of your VS Code installation.** VS Code has no API for window transparency, so this is the only way.

- `Enable Window Blur` adds one line to the end of `resources/app/out/main.js`. The line sits between the markers `/* acciblur-start */` and `/* acciblur-end */` and loads a small script from the extension's storage folder.
- The script runs in the main process of VS Code. It sets the window backdrop material and adds CSS that makes the surfaces see-through.
- On Windows 10 the script starts Windows PowerShell once for each window to turn the blur on, because VS Code has no function for the Windows 10 blur. The blur appears one or two seconds after the window opens.
- No other file is changed. VS Code does not verify `main.js`, so there is no "installation appears to be corrupt" warning.
- `Disable Window Blur` and uninstalling the extension remove the line.
- The theme per project uses only the public settings API and changes no VS Code files.

Every VS Code update installs a clean `main.js`. AcciBlur adds the line again on the next start and asks you to restart VS Code once.

If VS Code is installed for all users (in `Program Files`), start it as administrator once to enable or disable the blur.

## Known limits

- The integrated terminal stays solid with GPU rendering. Set `"terminal.integrated.gpuAcceleration": "off"` for a see-through terminal.
- A webview (an extension page or panel) is see-through only where it paints with the theme colors. A webview with colors of its own stays solid.
- Floating editor windows are not blurred.
- Windows 11 shows a solid color instead of the blur when the window is inactive, in battery saver mode, or when "Transparency effects" is off in Windows settings.
- On Windows 10 the blur can extend a few pixels outside the left, right and bottom edges of a window that is not maximized.
- A VS Code update can change the internals this extension relies on. If the blur stops working, disable it and [report an issue](https://github.com/accidev/AcciBlur/issues).

## Restore by hand

If VS Code does not start after you enable the blur, open `resources/app/out/main.js` in the VS Code installation folder. In recent versions the file is one folder deeper, for example `Microsoft VS Code\661626d0e7\resources\app\out\main.js`. Delete everything from `/* acciblur-start */` to `/* acciblur-end */` and save. Reinstalling VS Code does the same.

## License

[MIT](LICENSE)
