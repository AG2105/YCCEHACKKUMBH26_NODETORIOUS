import { readFileSync } from 'node:fs';
import { validateContract, contractNames } from '../src/contracts/validator.js';
const directory = new URL('../../contracts/fixtures/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', directory), 'utf8'));
let failures = 0;
for (const entry of manifest) {
  const data = JSON.parse(readFileSync(new URL(entry.file, directory), 'utf8'));
  const result = validateContract(entry.schema, data);
  if (result.valid !== entry.valid) { console.error(entry.file, result.errors); failures++; }
}
if (failures) process.exitCode = 1;
else console.info(`Validated ${contractNames.length} schemas and ${manifest.length} synthetic fixtures.`);
