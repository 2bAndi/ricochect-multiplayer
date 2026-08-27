// Prüft die Sprachdateien.
//
//   node test/i18n-test.js
//
// Fehlende Übersetzungen fallen im Spiel nicht auf — der Text erscheint dann
// einfach auf Deutsch. Deshalb hier maschinell: gleiche Schlüssel überall,
// gleiche Platzhalter, und jeder vom Server verschickte Schlüssel existiert.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRINGS, LANGS, makeT } from '../public/i18n.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
const fail = (m) => {
  console.error('FEHLER: ' + m);
  errors++;
};
const ok = (m) => console.log('  ✓ ' + m);

const base = STRINGS.de;
const baseKeys = Object.keys(base).sort();

// --- 1. Vollständigkeit ------------------------------------------------------

for (const { id } of LANGS) {
  if (!STRINGS[id]) {
    fail(`Sprache "${id}" steht in LANGS, hat aber keine Texte`);
    continue;
  }
  const keys = Object.keys(STRINGS[id]).sort();
  const missing = baseKeys.filter((k) => !keys.includes(k));
  const extra = keys.filter((k) => !baseKeys.includes(k));
  if (missing.length) fail(`${id}: ${missing.length} fehlende Schlüssel — ${missing.join(', ')}`);
  if (extra.length) fail(`${id}: unbekannte Schlüssel — ${extra.join(', ')}`);
}
if (!errors) ok(`alle ${LANGS.length} Sprachen haben dieselben ${baseKeys.length} Schlüssel`);

// --- 2. Platzhalter ----------------------------------------------------------

const placeholders = (s) => (String(s).match(/\{(\w+)\}/g) || []).sort().join(',');

for (const { id } of LANGS) {
  if (id === 'de' || !STRINGS[id]) continue;
  for (const key of baseKeys) {
    const a = placeholders(base[key]);
    const b = placeholders(STRINGS[id][key] ?? '');
    if (a !== b) fail(`${id}/${key}: Platzhalter weichen ab — de[${a}] vs ${id}[${b}]`);
  }
}
if (!errors) ok('Platzhalter stimmen in allen Sprachen überein');

// --- 3. Schlüssel, die der Server verschickt ---------------------------------

const sources = ['src/game.js', 'server.js'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const used = new Set();
for (const re of [/\bnote\('([a-zA-Z]+)'/g, /\berr\('([a-zA-Z]+)'/g, /key: '([a-zA-Z]+)'/g]) {
  for (const m of sources.matchAll(re)) used.add(m[1]);
}
// Fehlschlag-Gründe werden als Wert durchgereicht, nicht als Aufrufparameter.
for (const m of sources.matchAll(/failDemo\('([a-zA-Z]+)'\)/g)) used.add(m[1]);

const unknown = [...used].filter((k) => !(k in base));
if (unknown.length) fail(`Server verschickt Schlüssel ohne Übersetzung: ${unknown.join(', ')}`);
else ok(`alle ${used.size} vom Server verschickten Schlüssel sind übersetzt`);

// --- 4. Übersetzungsfunktion -------------------------------------------------

const t = makeT('da');
if (t('logBid', { name: 'Ida', n: 3 }) !== 'Ida byder 3.') fail('Platzhalter werden nicht ersetzt');
if (t('gibtsNicht') !== 'gibtsNicht') fail('unbekannte Schlüssel sollten sichtbar durchgereicht werden');
if (makeT('xx')('room') !== base.room) fail('unbekannte Sprache fällt nicht auf Deutsch zurück');
if (!errors) ok('Ersetzung und Rückfall funktionieren');

console.log('---');
console.log(errors === 0 ? 'OK — Sprachdateien bestanden.' : `FEHLGESCHLAGEN (${errors})`);
process.exit(errors === 0 ? 0 : 1);
