// Erzeugt ein selbstsigniertes Zertifikat für den Spielserver.
//
// Warum das überhaupt nötig ist: Browser geben die Kamera nur im "sicheren
// Kontext" frei — also über HTTPS oder auf localhost. Ein Handy, das auf
// http://192.168.x.x:17384 zugreift, bekommt navigator.mediaDevices gar nicht
// erst zu sehen. Ohne Zertifikat läuft die Scan-Seite auf dem Handy also nur
// über den Umweg "Foto hochladen".
//
// Es wird openssl benutzt, statt eine Bibliothek ins Projekt zu holen:
// Unter Windows liegt es bei jeder Git-Installation dabei, unter macOS und
// Linux ist es ohnehin da. Eine Abhängigkeit nur für diesen einen Schritt
// wäre ein schlechter Tausch.
//
// Das Zertifikat trägt alle lokalen IP-Adressen als Alternativnamen ein —
// ohne das lehnt das Handy die Verbindung ab, statt nur zu warnen.
//
//   node tools/make-cert.js

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const CERT_DIR = path.join(ROOT, 'certs');
export const KEY_FILE = path.join(CERT_DIR, 'server.key');
export const CRT_FILE = path.join(CERT_DIR, 'server.crt');

/** Mögliche Fundorte von openssl, inklusive der Git-Installation unter Windows. */
function findOpenssl() {
  const candidates = [
    'openssl',
    'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
    'C:\\Program Files (x86)\\Git\\usr\\bin\\openssl.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'usr', 'bin', 'openssl.exe'),
    '/usr/bin/openssl',
    '/usr/local/bin/openssl',
    '/opt/homebrew/bin/openssl',
  ];
  for (const c of candidates) {
    if (!c) continue;
    const probe = spawnSync(c, ['version'], { encoding: 'utf8' });
    if (probe.status === 0) return { cmd: c, version: probe.stdout.trim() };
  }
  return null;
}

export function localAddresses() {
  const out = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
    }
  }
  return [...new Set(out)];
}

export function certExists() {
  return fs.existsSync(KEY_FILE) && fs.existsSync(CRT_FILE);
}

export function makeCert({ force = false, quiet = false } = {}) {
  if (certExists() && !force) {
    if (!quiet) console.log(`Zertifikat vorhanden: ${CRT_FILE}`);
    return { ok: true, existed: true };
  }

  const openssl = findOpenssl();
  if (!openssl) {
    return {
      ok: false,
      reason:
        'openssl nicht gefunden.\n' +
        '  Windows: Git für Windows installieren (bringt openssl mit) oder\n' +
        '           den Pfad zu openssl.exe in die Umgebungsvariable PATH aufnehmen.\n' +
        '  macOS/Linux: openssl über den Paketmanager installieren.',
    };
  }

  fs.mkdirSync(CERT_DIR, { recursive: true });

  const ips = localAddresses();
  const alt = [
    'DNS:localhost',
    `DNS:${os.hostname()}`,
    `DNS:${os.hostname()}.local`,
    'IP:127.0.0.1',
    ...ips.map((ip) => `IP:${ip}`),
  ].join(',');

  const confFile = path.join(CERT_DIR, 'openssl.cnf');
  fs.writeFileSync(
    confFile,
    [
      '[req]',
      'distinguished_name = dn',
      'x509_extensions = ext',
      'prompt = no',
      '',
      '[dn]',
      'CN = Ricochet Robots (lokal)',
      'O = Ricochet Robots',
      '',
      '[ext]',
      'basicConstraints = critical, CA:FALSE',
      'keyUsage = critical, digitalSignature, keyEncipherment',
      'extendedKeyUsage = serverAuth',
      `subjectAltName = ${alt}`,
      '',
    ].join('\n')
  );

  const res = spawnSync(
    openssl.cmd,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      KEY_FILE,
      '-out',
      CRT_FILE,
      '-days',
      '825', // was Browser als Obergrenze für Serverzertifikate akzeptieren
      '-config',
      confFile,
    ],
    { encoding: 'utf8' }
  );

  if (res.status !== 0) {
    return { ok: false, reason: `openssl ist fehlgeschlagen:\n${res.stderr || res.stdout}` };
  }

  if (!quiet) {
    console.log(`\n  Zertifikat erzeugt mit ${openssl.version}\n`);
    console.log(`  Schlüssel   ${KEY_FILE}`);
    console.log(`  Zertifikat  ${CRT_FILE}`);
    console.log(`\n  Gültig für: ${alt.replace(/,/g, ', ')}\n`);
    console.log('  Es ist selbstsigniert — Browser zeigen beim ersten Aufruf eine Warnung.');
    console.log('  Einmal "Erweitert" und "Trotzdem fortfahren", dann merkt der Browser es sich.\n');
  }
  return { ok: true, existed: false };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('make-cert.js')) {
  const out = makeCert({ force: process.argv.includes('--force') });
  if (!out.ok) {
    console.error('\n' + out.reason + '\n');
    process.exit(1);
  }
}
