import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC_DIR = fileURLToPath(new URL('../../public', import.meta.url));

export const APP_JS_MODULES = Object.freeze([
  'app.js',
  'services-hub.js',
  'timeline.js',
  'workspace-docks.js',
  'workspace-events.js',
  'model-picker.js',
  'autopilot-ui.js',
]);

export const WORKSPACE_CSS_MODULES = Object.freeze([
  'workspace.css',
  'panels-settings.css',
  'conclave-docks.css',
  'polish-spine.css',
  'features.css',
]);

export async function readAppBundleJs() {
  const parts = await Promise.all(
    APP_JS_MODULES.map(f => fs.readFile(path.join(PUBLIC_DIR, f), 'utf8'))
  );
  return parts.join('\n');
}

export async function readWorkspaceBundleCss() {
  const parts = await Promise.all(
    WORKSPACE_CSS_MODULES.map(f => fs.readFile(path.join(PUBLIC_DIR, f), 'utf8'))
  );
  return parts.join('\n');
}
