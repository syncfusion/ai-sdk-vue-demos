import { copyFile, mkdir, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { loadEnvironment, sdkRoot } from '../server/environment.mjs';

loadEnvironment();
const browser = 'src';
const generated = '.sample-browser';
await mkdir(generated, { recursive: true });
const sdk = await realpath(sdkRoot()).catch(() => {
  throw new Error('The @syncfusion/ai-* packages are not installed. Run npm install first.');
});
const link = resolve(generated, 'sdk');
if (await realpath(link).catch(() => undefined) !== sdk) {
  await rm(link, { force: true });
  await symlink(sdk, link, 'junction');
}

const modules = {
  'ai-core': 'ai-core/dist/index',
  'ai-core-ui': 'ai-core/dist/ui',
  'ai-core-router': 'ai-core/dist/router-api',
  'ai-contract': 'ai-contract/dist/index',
  'ai-diagnostics': 'ai-diagnostics/dist/index',
  'ai-governance': 'ai-governance/dist/index'
};
await build({
  entryPoints: Object.fromEntries(Object.entries(modules).map(([name, entry]) => [name, resolve(sdk, entry + '.js')])),
  outdir: generated,
  bundle: true,
  format: 'esm',
  splitting: true,
  platform: 'browser',
  target: 'es2022',
  plugins: [{
    name: 'sample-browser-node-shims',
    setup(plugin) {
      plugin.onResolve({ filter: /^node:/ }, ({ path }) => {
        const shim = path === 'node:crypto' ? 'node-crypto' : path === 'node:async_hooks' ? 'node-async-hooks' : 'node-server-only';
        return { path: resolve(browser, 'browser/shims', shim + '.ts') };
      });
    }
  }]
});
await copyFile(resolve(sdk, 'ai-diagnostics/dist/trace-viewer.html'), resolve(generated, 'trace-viewer.html'));
for (const [name, entry] of Object.entries(modules)) {
  await writeFile(`${generated}/${name}.d.ts`, `export * from './sdk/${entry}.js';\n`);
}

async function walk(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const files = await Promise.all(entries.map((entry) => {
    const path = `${folder}/${entry.name}`;
    return entry.isDirectory() ? walk(path) : [path];
  }));
  return files.flat().sort();
}
const sampleRoot = `${browser}/browser/samples`;
const common = ['src/SamplePage.vue', 'src/BrowserHeader.vue', `${browser}/browser/framework/controls.ts`, `${browser}/browser/framework/primitives.ts`];
const files = await Promise.all(common.map(source));
async function source(path) { return { path, text: await readFile(path, 'utf8') }; }
const sampleSources = {};
for (const folder of await readdir(sampleRoot)) {
  const own = (await walk(`${sampleRoot}/${folder}`)).filter((path) => /\.(ts|tsx|vue|html)$/.test(path));
  const ownSources = await Promise.all(own.map(source));
  const helpers = new Set();
  for (const { text } of ownSources) {
    for (const match of text.matchAll(/from '(?:\.\.\/)+sdk\/([\w-]+)'/g)) helpers.add(match[1]);
  }
  const sdkSources = await Promise.all([...helpers].map((name) => source(`${browser}/browser/sdk/${name}.ts`)));
  sampleSources[folder] = [...files, ...ownSources, ...sdkSources];
}
await writeFile(`${generated}/source.js`, `export const sampleSources = ${JSON.stringify(sampleSources)};\n`);
await writeFile(`${generated}/source.d.ts`, 'export const sampleSources: Record<string, { path: string; text: string }[]>;\n');
const license = process.env.VITE_SYNCFUSION_LICENSE_KEY || process.env.SYNCFUSION_LICENSE_KEY || '';
const onlineDemo = process.env.ONLINE_DEMO === 'true';
const aiApiBase = (process.env.AI_API_BASE || '').replace(/\/$/, '');
await writeFile(`${generated}/license.ts`, `export const license = ${JSON.stringify(license)};\nexport const onlineDemo = ${onlineDemo};\nexport const aiApiBase = ${JSON.stringify(aiApiBase)};\n`);
