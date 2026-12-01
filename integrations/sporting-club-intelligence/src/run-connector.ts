// Runs one discovery connector and prints normalised source_records rows as JSON (no database access).
// Usage: npx tsx src/run-connector.ts <connector_key> <source_id> [out.json]
import { writeFile } from 'node:fs/promises';
import { CONNECTORS } from '../lib/connectors';
import { toSourceRow } from '../lib/scan';

const [key, sourceId, out] = process.argv.slice(2);
const connector = CONNECTORS[key];
if (!connector || !sourceId) {
  console.error(`Usage: run-connector <${Object.keys(CONNECTORS).join('|')}> <source_id> [out.json]`);
  process.exit(1);
}
const { records, notes } = await connector.run();
const rows = records.map((r) => toSourceRow(sourceId, null, r));
console.error(notes.join('\n'));
if (out) await writeFile(out, JSON.stringify(rows));
else console.log(JSON.stringify(rows));
