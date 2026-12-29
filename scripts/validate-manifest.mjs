import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// Validate against the host build when present (it knows every slot type), else the installed package.
const candidates = [process.env.PC_SHARED_ENTRY, '/home/paperclip/projects/paperclip-worktrees/deploy-2026-12-29/packages/shared/dist/index.js'];
const entry = candidates.find((c) => c && fs.existsSync(c));
const { pluginManifestV1Schema } = entry ? await import(pathToFileURL(entry).href) : await import('@paperclipai/shared');
console.log(`validating with ${entry ?? '@paperclipai/shared (installed)'}`);

const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
pluginManifestV1Schema.parse(manifest);
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (manifest.id !== 'mzaferyahsi.portfolio') throw new Error('Unexpected plugin id');
if (manifest.version !== pkg.version) throw new Error('manifest.json and package.json versions differ');
console.log('manifest valid');
