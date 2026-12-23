// Writes the action catalogue's JSON Schema for the AI service (the Node API is the source of truth).
// Run: npm run export:catalogue
import fs from 'node:fs';
import path from 'node:path';
import { intentJsonSchema, CATALOGUE } from '../src/modules/voice/catalogue';

const out = path.resolve(__dirname, '../../shared/intent.schema.json');
const summary = Object.fromEntries(Object.entries(CATALOGUE).map(([k, v]) => [k, { kind: v.kind, description: v.description }]));
fs.writeFileSync(out, JSON.stringify({ ...intentJsonSchema(), 'x-catalogue': summary }, null, 2) + '\n');
console.log(`wrote ${out} (${Object.keys(CATALOGUE).length} action types)`);
