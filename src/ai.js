// Anbindung eines Bildverstehen-Modells — anbieterunabhängig.
//
// Warum überhaupt über den Server und nicht direkt aus dem Browser: Ein
// Schlüssel im Browser wäre für jeden im Netz lesbar, der die Seite aufruft.
// Der Server hält ihn, der Browser schickt nur Bilder.
//
// Zwei Anbieter reichen für alles:
//   anthropic          — Claude über die offizielle Schnittstelle
//   openai-compatible  — alles, was /v1/chat/completions spricht: Ollama,
//                        LM Studio, vLLM, OpenRouter, llama.cpp
//
// Eingerichtet wird über Umgebungsvariablen ODER eine ai.config.json neben
// der package.json (die ist in .gitignore, damit kein Schlüssel im Repo
// landet). Ohne Einrichtung bleibt alles still: Die Scan-Seite arbeitet dann
// rein rechnerisch weiter und zeigt die KI-Schaltfläche als nicht verfügbar.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = path.join(__dirname, '..', 'ai.config.json');

function fileConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return {};
  }
}

export function aiConfig() {
  const f = fileConfig();
  const provider = process.env.AI_PROVIDER || f.provider || (process.env.ANTHROPIC_API_KEY ? 'anthropic' : '');
  const cfg = {
    provider,
    model: process.env.AI_MODEL || f.model || '',
    baseUrl: process.env.AI_BASE_URL || f.baseUrl || '',
    apiKey: process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY || f.apiKey || '',
    maxTokens: Number(process.env.AI_MAX_TOKENS || f.maxTokens || 1024),
    // Nicht jeder OpenAI-kompatible Dienst hängt unter /v1. Google etwa bietet
    // seine Kompatibilitätsschicht unter /v1beta/openai an. Ein überschreibbarer
    // Pfad kostet eine Zeile und erspart eine Sonderbehandlung je Anbieter.
    chatPath: process.env.AI_CHAT_PATH || f.chatPath || '/v1/chat/completions',
  };

  if (cfg.provider === 'anthropic') {
    cfg.baseUrl = cfg.baseUrl || 'https://api.anthropic.com';
    // Bewusst ohne eingebauten Standardnamen: Modellnamen veralten, und ein
    // fest verdrahteter Name, den es nicht mehr gibt, ist schwerer zu finden
    // als eine klare Fehlermeldung.
    cfg.ready = !!(cfg.apiKey && cfg.model);
    cfg.missing = [!cfg.apiKey && 'apiKey', !cfg.model && 'model'].filter(Boolean);
  } else if (cfg.provider === 'openai-compatible') {
    cfg.baseUrl = cfg.baseUrl || 'http://localhost:11434';
    cfg.ready = !!cfg.model;
    cfg.missing = [!cfg.model && 'model'].filter(Boolean);
  } else {
    cfg.ready = false;
    cfg.missing = ['provider'];
  }
  return cfg;
}

/** Was die Oberfläche über die Einrichtung wissen darf — ohne Schlüssel. */
export function aiStatus() {
  const c = aiConfig();
  return {
    available: c.ready,
    provider: c.provider || null,
    model: c.model || null,
    baseUrl: c.provider === 'openai-compatible' ? c.baseUrl : null,
    missing: c.missing,
  };
}

/**
 * Stellt dem Modell eine Frage zu einem oder mehreren Bildern.
 *
 * @param {{ prompt: string, images: {media_type:string, data:string}[], schemaHint?: string }} req
 * @returns {Promise<{ text: string, raw: object }>}
 */
export async function askVision({ prompt, images, maxTokens }) {
  const cfg = aiConfig();
  if (!cfg.ready) throw new Error(`KI nicht eingerichtet (fehlt: ${cfg.missing.join(', ')})`);

  const limit = maxTokens || cfg.maxTokens;

  if (cfg.provider === 'anthropic') {
    const content = [
      ...images.map((im) => ({
        type: 'image',
        source: { type: 'base64', media_type: im.media_type, data: im.data },
      })),
      { type: 'text', text: prompt },
    ];
    const res = await fetch(`${cfg.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: limit,
        messages: [{ role: 'user', content }],
      }),
    });
    if (!res.ok) throw new Error(`KI-Dienst antwortet ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text = (data.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');
    return { text, raw: data };
  }

  // openai-compatible
  const content = [
    { type: 'text', text: prompt },
    ...images.map((im) => ({
      type: 'image_url',
      image_url: { url: `data:${im.media_type};base64,${im.data}` },
    })),
  ];
  const headers = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
  const res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}${cfg.chatPath}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: limit,
      temperature: 0,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!res.ok) throw new Error(`KI-Dienst antwortet ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return { text: data.choices?.[0]?.message?.content ?? '', raw: data };
}

/**
 * Holt das erste JSON-Objekt aus einer Antwort.
 * Modelle rahmen JSON gern mit Fließtext oder Codeblöcken ein — das hier ist
 * nachsichtig, statt darauf zu bestehen, dass sie es lassen.
 */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start === -1) throw new Error('Keine JSON-Antwort erhalten');
  // Von hinten her kürzen, bis es parst — billiger als ein Klammerzähler und
  // kommt mit angehängtem Geschwätz zurecht.
  for (let end = body.length; end > start; end--) {
    const slice = body.slice(start, end).trim();
    if (!/[\]}]$/.test(slice)) continue;
    try {
      return JSON.parse(slice);
    } catch {
      /* weiter kürzen */
    }
  }
  throw new Error('JSON-Antwort unlesbar');
}
