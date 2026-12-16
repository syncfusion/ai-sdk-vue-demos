import { loadEnvFile } from 'node:process';
import { resolve } from 'node:path';

export function loadEnvironment() {
  for (const path of ['.env.local', '.env']) {
    try { loadEnvFile(path); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export function sdkRoot() {
  return resolve('node_modules/@syncfusion');
}
