# Figazu for Firefox

Figazu is intended for self-distribution. On opening the popup, it identifies
the current Azure Boards work item and requests its creator's name, or
identifies the current Confluence page or selection. The user can then copy
the content, download a .fig or SVG file or explicitly transfer it to a Figma
design open in another tab. The internal Azure host is not public. No login
information or actual work items are included.

## Reproduce the submitted files

Build on Windows, Linux or macOS with access to the public npm registry.
The submitted bundle was reproduced on Windows with Node.js 24.21.0
and npm 11.19.0. No browser, Figma account or internal network is required.

1. Install Node.js 24 with the bundled npm 11 from https://nodejs.org/en/download/
   using the installer or archive for your OS. Ensure the Node.js bin directory
   is on PATH. Check the major versions with `node --version` and `npm --version`.
2. Extract this source ZIP into an empty directory and open a terminal in the
   directory containing README.md. Keep the files' original line endings.
3. Run these two commands. The first installs all build dependencies from the
   lockfile. The second generates the library inside the extension directory.

```sh
npm ci --prefix tools --include=dev
npm run build:review --prefix tools
```

The complete submission is now in extension/ with manifest.json at its root.
Compare the files there against the extracted submission, ignoring ZIP metadata.
Do not package tools/ or this file.

All first-party JS, HTML and CSS are already readable in extension/.
The only bundled file is extension/vendor/figma.js. The entry point is
tools/vendor-entry.mjs. esbuild bundles and minifies the npm libraries for
Figma conversion and ZIP support. Exact dependency versions and integrity
hashes are in tools/package-lock.json. Fonts, icons and license notices are
static resources.
