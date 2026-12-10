import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseProjectId = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    firebaseProjectId = typeof raw.projectId === 'string' ? raw.projectId : '';
  } catch {
    firebaseProjectId = '';
  }
}

if (firebaseProjectId && getApps().length === 0) {
  initializeApp({ projectId: firebaseProjectId });
}

const ADMIN_EMAIL = 'solartechse3@gmail.com';
const PORT = 3000;

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
function getLicenseSecret(): string {
  const configured = process.env.LICENSE_SECRET?.trim();
  return configured && configured.length >= 8 ? configured : RUNTIME_FALLBACK_SECRET;
}

interface BoundDevice {
  deviceId: string;
  deviceLabel: string;
  boundAtIso: string;
  lastSeenIso: string;
}

interface GeneratedLicenseEntry {
  keyCode: string;
  keyId: string;
  keyHash?: string;
  proof?: string;
  planName: string;
  durationDays: number;
  maxDevices: number;
  expiresAtIso: string;
  status: 'active' | 'revoked';
  note: string;
  source: 'telegram' | 'admin-ui';
  createdAtIso: string;
  boundDevices: BoundDevice[];
}

const DATA_DIR = path.resolve(__dirname, '.data');
const LEDGER_FILE = path.resolve(DATA_DIR, 'licenses_ledger.json');

const licenseLedger = new Map<string, GeneratedLicenseEntry>();
const revokedKeyIds = new Set<string>();
const deviceBindings = new Map<string, BoundDevice[]>();
let configuredPublicUrl = '';

function loadLedger(): void {
  try {
    if (fs.existsSync(LEDGER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf-8'));
      if (typeof parsed.publicAppUrl === 'string') {
        configuredPublicUrl = parsed.publicAppUrl;
      }
      if (Array.isArray(parsed.entries)) {
        for (const entry of parsed.entries as GeneratedLicenseEntry[]) {
          if (entry && entry.keyId) {
            const normalized: GeneratedLicenseEntry = {
              ...entry,
              maxDevices: entry.maxDevices || 1,
              boundDevices: Array.isArray(entry.boundDevices) ? entry.boundDevices : [],
            };
            licenseLedger.set(entry.keyId, normalized);
            deviceBindings.set(entry.keyId, normalized.boundDevices);
            if (entry.status === 'revoked') {
              revokedKeyIds.add(entry.keyId);
            }
          }
        }
      }
      if (Array.isArray(parsed.revokedIds)) {
        for (const id of parsed.revokedIds as string[]) {
          revokedKeyIds.add(id);
        }
      }
      if (parsed.bindings && typeof parsed.bindings === 'object') {
        for (const [kId, devs] of Object.entries(parsed.bindings as Record<string, BoundDevice[]>)) {
          if (Array.isArray(devs)) {
            deviceBindings.set(kId, devs);
          }
        }
      }
    }
  } catch {
    // Ignore corrupt local ledger
  }
}

function saveLedger(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const entries = Array.from(licenseLedger.values()).slice(-300).map((e) => ({
      ...e,
      boundDevices: deviceBindings.get(e.keyId) || e.boundDevices || [],
    }));
    const revokedIds = Array.from(revokedKeyIds);
    const bindings: Record<string, BoundDevice[]> = {};
    for (const [k, v] of deviceBindings.entries()) {
      bindings[k] = v;
    }
    fs.writeFileSync(
      LEDGER_FILE,
      JSON.stringify({ publicAppUrl: configuredPublicUrl, entries, revokedIds, bindings }, null, 2),
      'utf-8'
    );
  } catch {
    // Ignore write errors in read-only containers
  }
}

loadLedger();

function normalizePublicAppUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('URL must use https:// or http://.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

function getCustomerAppUrl(): string {
  const custom = configuredPublicUrl.trim().replace(/\/+$/, '');
  if (custom && (custom.startsWith('https://') || custom.startsWith('http://'))) return custom;
  const envUrl = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  return envUrl;
}

function signPayload(payload: string): string {
  return crypto
    .createHmac('sha256', getLicenseSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 10)
    .toUpperCase();
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function getAsymmetricSigningKeys(): {
  privateKey: crypto.KeyObject;
  publicJwkString: string;
} {
  const secret = getLicenseSecret();
  for (let counter = 0; counter < 16; counter++) {
    const candidate = crypto
      .createHash('sha256')
      .update(`ecdsa-p256:${counter}:${secret}`)
      .digest();
    try {
      const ecdh = crypto.createECDH('prime256v1');
      ecdh.setPrivateKey(candidate);
      const pub = ecdh.getPublicKey();
      const jwkPub = {
        kty: 'EC',
        crv: 'P-256',
        x: pub.subarray(1, 33).toString('base64url'),
        y: pub.subarray(33, 65).toString('base64url'),
      };
      const privateKey = crypto.createPrivateKey({
        key: { ...jwkPub, d: candidate.toString('base64url') },
        format: 'jwk',
      });
      return { privateKey, publicJwkString: JSON.stringify(jwkPub) };
    } catch {
      // Retry if scalar happened to be out of range
    }
  }
  throw new Error('Unable to derive ECDSA P-256 signing key.');
}

function signKeyProof(keyCode: string): string {
  const { privateKey } = getAsymmetricSigningKeys();
  return crypto
    .sign('sha256', Buffer.from(keyCode.trim().toUpperCase(), 'utf-8'), {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    })
    .toString('base64url');
}

function generateSignedLicenseKey(
  durationDays: number,
  maxDevices: number,
  planName: string,
  note: string,
  source: 'telegram' | 'admin-ui'
): GeneratedLicenseEntry {
  const safeDays = Math.max(1, Math.min(36500, Math.round(durationDays)));
  const safeDevices = Math.max(1, Math.min(50, Math.round(maxDevices)));
  const planCode =
    safeDays >= 3650
      ? 'LIFE'
      : safeDays >= 365
        ? 'PRO1Y'
        : safeDays >= 90
          ? 'PRO90'
          : `PRO${safeDays}D`;

  const now = new Date();
  const expiryDate = new Date(now.getTime() + safeDays * 86400_000);
  const expiryStamp =
    safeDays >= 3650
      ? 'LIFE'
      : `${expiryDate.getUTCFullYear()}${String(expiryDate.getUTCMonth() + 1).padStart(2, '0')}${String(expiryDate.getUTCDate()).padStart(2, '0')}`;

  const keyId = crypto.randomBytes(4).toString('hex').toUpperCase();
  const devTag = `D${safeDevices}`;
  const payload = `${planCode}:${expiryStamp}:${devTag}:${keyId}`;
  const sig = signPayload(payload);
  const keyCode = `USD-${planCode}-${expiryStamp}-${devTag}-${keyId}-${sig}`;
  const keyHash = sha256Hex(keyCode);
  const proof = signKeyProof(keyCode);

  const entry: GeneratedLicenseEntry = {
    keyCode,
    keyId,
    keyHash,
    proof,
    planName: planName || (safeDays >= 3650 ? 'Lifetime Pro' : `${safeDays}-Day Pro`),
    durationDays: safeDays,
    maxDevices: safeDevices,
    expiresAtIso: safeDays >= 3650 ? '2099-12-31T23:59:59.000Z' : expiryDate.toISOString(),
    status: 'active',
    note: note.slice(0, 160),
    source,
    createdAtIso: now.toISOString(),
    boundDevices: [],
  };

  licenseLedger.set(keyId, entry);
  deviceBindings.set(keyId, []);
  saveLedger();
  return entry;
}

function verifyAndBindLicenseKey(
  rawKey: string,
  deviceId?: string,
  deviceLabel?: string,
  dryRun = false
): {
  valid: boolean;
  reason?: 'invalid' | 'revoked' | 'expired' | 'device_limit';
  keyId?: string;
  planName?: string;
  durationDays?: number;
  maxDevices?: number;
  boundDeviceCount?: number;
  boundDeviceLabels?: string[];
  expiresAtIso?: string;
  error?: string;
} {
  const cleaned = rawKey.trim().toUpperCase();
  const parts = cleaned.split('-');

  let planCode = '';
  let expiryStamp = '';
  let maxDevices = 1;
  let keyId = '';
  let sig = '';
  let payloadToSign = '';

  if (parts.length === 5 && parts[0] === 'USD') {
    // Legacy 5-part key (defaults to 1 device)
    [, planCode, expiryStamp, keyId, sig] = parts;
    payloadToSign = `${planCode}:${expiryStamp}:${keyId}`;
  } else if (parts.length === 6 && parts[0] === 'USD') {
    // New 6-part key with embedded D<maxDevices>
    const devTag = parts[3];
    if (!/^D\d{1,2}$/.test(devTag)) {
      return { valid: false, reason: 'invalid', error: 'Invalid device limit tag in license key.' };
    }
    maxDevices = Math.max(1, Math.min(50, Number(devTag.slice(1))));
    [, planCode, expiryStamp, , keyId, sig] = parts;
    payloadToSign = `${planCode}:${expiryStamp}:${devTag}:${keyId}`;
  } else {
    return {
      valid: false,
      reason: 'invalid',
      error: 'Invalid license key format.',
    };
  }

  if (!/^[A-Z0-9]{4,16}$/.test(keyId) || !/^[A-F0-9]{10}$/.test(sig)) {
    return { valid: false, reason: 'invalid', error: 'Malformed license key segments.' };
  }

  const expectedSig = signPayload(payloadToSign);
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'invalid', error: 'Invalid license signature.' };
  }

  if (revokedKeyIds.has(keyId)) {
    return {
      valid: false,
      reason: 'revoked',
      keyId,
      error: 'This license key has been revoked by the administrator.',
    };
  }

  let expiresAtIso = '2099-12-31T23:59:59.000Z';
  let durationDays = 36500;
  if (expiryStamp !== 'LIFE') {
    if (!/^\d{8}$/.test(expiryStamp)) {
      return { valid: false, reason: 'invalid', error: 'Invalid expiration date in license key.' };
    }
    const y = Number(expiryStamp.slice(0, 4));
    const m = Number(expiryStamp.slice(4, 6)) - 1;
    const d = Number(expiryStamp.slice(6, 8));
    const expDate = new Date(Date.UTC(y, m, d, 23, 59, 59));
    if (Number.isNaN(expDate.getTime())) {
      return { valid: false, reason: 'invalid', error: 'Unparseable expiration date.' };
    }
    if (expDate.getTime() < Date.now()) {
      const formattedDate = `${expiryStamp.slice(0, 4)}-${expiryStamp.slice(4, 6)}-${expiryStamp.slice(6, 8)}`;
      return {
        valid: false,
        reason: 'expired',
        keyId,
        expiresAtIso: expDate.toISOString(),
        error: `License expired on ${formattedDate}. Please renew to continue.`,
      };
    }
    expiresAtIso = expDate.toISOString();
    durationDays = Math.max(1, Math.ceil((expDate.getTime() - Date.now()) / 86400_000));
  }

  // Enforce Device Limit
  const cleanDeviceId = (deviceId || '').trim().slice(0, 80);
  const cleanDeviceLabel = (deviceLabel || 'Web Browser').trim().slice(0, 80);
  const currentBindings = deviceBindings.get(keyId) || [];

  if (cleanDeviceId) {
    const existingIdx = currentBindings.findIndex((b) => b.deviceId === cleanDeviceId);
    const nowIso = new Date().toISOString();
    if (existingIdx !== -1) {
      if (!dryRun) {
        currentBindings[existingIdx].lastSeenIso = nowIso;
        if (cleanDeviceLabel) {
          currentBindings[existingIdx].deviceLabel = cleanDeviceLabel;
        }
        deviceBindings.set(keyId, currentBindings);
        saveLedger();
      }
    } else if (currentBindings.length < maxDevices) {
      if (!dryRun) {
        currentBindings.push({
          deviceId: cleanDeviceId,
          deviceLabel: cleanDeviceLabel,
          boundAtIso: nowIso,
          lastSeenIso: nowIso,
        });
        deviceBindings.set(keyId, currentBindings);
        const ledgerEntry = licenseLedger.get(keyId);
        if (ledgerEntry) {
          ledgerEntry.boundDevices = currentBindings;
        }
        saveLedger();
      }
    } else {
      return {
        valid: false,
        reason: 'device_limit',
        keyId,
        maxDevices,
        boundDeviceCount: currentBindings.length,
        boundDeviceLabels: currentBindings.map((b) => b.deviceLabel),
        error: `Device limit reached (${currentBindings.length}/${maxDevices} devices). Already registered on: ${currentBindings.map((b) => b.deviceLabel).join(', ')}.`,
      };
    }
  }

  const planName =
    planCode === 'LIFE'
      ? 'Lifetime Pro'
      : planCode === 'PRO1Y'
        ? '1-Year Pro'
        : planCode === 'PRO90'
          ? '90-Day Pro'
          : `${planCode} Pro`;

  return {
    valid: true,
    keyId,
    planName,
    durationDays,
    maxDevices,
    boundDeviceCount: currentBindings.length,
    boundDeviceLabels: currentBindings.map((b) => b.deviceLabel),
    expiresAtIso,
  };
}

async function requireAdminAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !firebaseProjectId) {
    res.status(401).json({ error: 'Authentication unavailable.' });
    return;
  }
  try {
    const decoded = await getAuth().verifyIdToken(idToken);
    if (!decoded.email_verified || decoded.email !== ADMIN_EMAIL) {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    (req as Request & { adminUid?: string }).adminUid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
  }
}

function getAllowedTelegramChatIds(): Set<string> {
  const raw = process.env.TELEGRAM_ADMIN_CHAT_ID || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function getTelegramWebhookSecret(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  return crypto
    .createHmac('sha256', getLicenseSecret())
    .update(`tg:${token}`)
    .digest('hex')
    .slice(0, 32);
}

async function sendTelegramMessage(chatId: string | number, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
  } catch {
    // Ignore transient Telegram network errors
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; username?: string; first_name?: string };
    text?: string;
  };
}

function extractKeyIdFromArg(rawArg: string): string {
  const target = rawArg.trim().toUpperCase();
  const parts = target.split('-');
  if (parts.length === 5 && parts[0] === 'USD') return parts[3];
  if (parts.length === 6 && parts[0] === 'USD') return parts[4];
  return target;
}

async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const msg = update.message;
  if (!msg || !msg.text) return;

  const chatIdStr = String(msg.chat.id);
  const text = msg.text.trim();
  const [rawCmd, ...args] = text.split(/\s+/);
  const cmd = rawCmd.split('@')[0].toLowerCase();

  const allowedIds = getAllowedTelegramChatIds();
  const isAuthorized = allowedIds.size > 0 && allowedIds.has(chatIdStr);

  if (cmd === '/start' || cmd === '/help' || cmd === '/id') {
    const authStatus = isAuthorized
      ? 'Authorized Admin'
      : allowedIds.size === 0
        ? `Not configured yet. Add <code>${escapeHtml(chatIdStr)}</code> to TELEGRAM_ADMIN_CHAT_ID in Secrets.`
        : `Unauthorized (Your Chat ID: <code>${escapeHtml(chatIdStr)}</code>)`;

    await sendTelegramMessage(
      msg.chat.id,
      [
        '<b>Unique Solar Design — License Bot</b>',
        `Chat ID: <code>${escapeHtml(chatIdStr)}</code>`,
        `Status: ${authStatus}`,
        getCustomerAppUrl() ? `Website URL: ${escapeHtml(getCustomerAppUrl())}` : '',
        '',
        '<b>Admin Commands:</b>',
        '/gen30 [note] — 30-day key (1 device)',
        '/gen90 [note] — 90-day key (1 device)',
        '/gen365 [note] — 1-year key (1 device)',
        '/genlife [note] — Lifetime key (1 device)',
        '/gen &lt;days&gt; [devices] [note] — Custom days &amp; devices (e.g. /gen 30 2 SolarCo)',
        '/seturl &lt;https://user.github.io/repo&gt; — Set GitHub Pages customer link',
        '/devices &lt;KEY_OR_ID&gt; — Check bound devices',
        '/resetdev &lt;KEY_OR_ID&gt; — Reset device lock',
        '/revoke &lt;KEY_OR_ID&gt; — Revoke key',
        '/list — Recent keys',
      ]
        .filter(Boolean)
        .join('\n')
    );
    return;
  }

  if (!isAuthorized) {
    await sendTelegramMessage(
      msg.chat.id,
      `Access denied. Your Telegram Chat ID (<code>${escapeHtml(chatIdStr)}</code>) is not in TELEGRAM_ADMIN_CHAT_ID.`
    );
    return;
  }

  if (cmd === '/seturl') {
    const rawTarget = args[0] || '';
    if (!rawTarget) {
      await sendTelegramMessage(
        msg.chat.id,
        `Current Website URL: ${escapeHtml(getCustomerAppUrl() || '(not set)')}\nUsage: /seturl https://username.github.io/repo-name`
      );
      return;
    }
    try {
      configuredPublicUrl = normalizePublicAppUrl(rawTarget);
      saveLedger();
      await sendTelegramMessage(
        msg.chat.id,
        `Customer Website URL updated:\n<code>${escapeHtml(configuredPublicUrl)}</code>\n\nAll newly generated keys will now use this link.`
      );
    } catch (err) {
      await sendTelegramMessage(
        msg.chat.id,
        `Invalid URL: ${escapeHtml(err instanceof Error ? err.message : 'Must start with https://')}`
      );
    }
    return;
  }

  if (cmd === '/gen30' || cmd === '/gen90' || cmd === '/gen365' || cmd === '/genlife' || cmd === '/gen') {
    let days = 30;
    let devices = 1;
    let noteParts = args;

    if (cmd === '/gen90') days = 90;
    else if (cmd === '/gen365') days = 365;
    else if (cmd === '/genlife') days = 36500;
    else if (cmd === '/gen') {
      const parsedDays = Number(args[0]);
      if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 36500) {
        await sendTelegramMessage(
          msg.chat.id,
          'Usage: /gen &lt;days 1-36500&gt; [devices 1-50] [customer note]'
        );
        return;
      }
      days = Math.round(parsedDays);
      // Optional 2nd numeric argument for maxDevices
      if (args[1] && /^\d{1,2}$/.test(args[1])) {
        const parsedDev = Number(args[1]);
        if (parsedDev >= 1 && parsedDev <= 50) {
          devices = parsedDev;
          noteParts = args.slice(2);
        } else {
          noteParts = args.slice(1);
        }
      } else {
        noteParts = args.slice(1);
      }
    }

    const note = noteParts.join(' ');
    const entry = generateSignedLicenseKey(
      days,
      devices,
      days >= 3650 ? 'Lifetime Pro' : `${days}-Day Pro`,
      note,
      'telegram'
    );

    const appUrl = getCustomerAppUrl();
    const proofParam = entry.proof ? `&sig=${encodeURIComponent(entry.proof)}` : '';
    const directActivateUrl = appUrl
      ? `${appUrl}/?key=${encodeURIComponent(entry.keyCode)}${proofParam}`
      : '';

    await sendTelegramMessage(
      msg.chat.id,
      [
        '<b>New License Key Generated</b>',
        `Key: <code>${escapeHtml(entry.keyCode)}</code>`,
        `Plan: ${escapeHtml(entry.planName)}`,
        `Device Limit: ${entry.maxDevices} device${entry.maxDevices > 1 ? 's' : ''}`,
        `Expires: ${entry.durationDays >= 3650 ? 'Lifetime' : escapeHtml(entry.expiresAtIso.slice(0, 10))}`,
        note ? `Customer: ${escapeHtml(note)}` : '',
        appUrl ? `\nWebsite: ${escapeHtml(appUrl)}` : '',
        directActivateUrl ? `1-Click Open: ${escapeHtml(directActivateUrl)}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
    return;
  }

  if (cmd === '/devices') {
    const target = args[0];
    if (!target) {
      await sendTelegramMessage(msg.chat.id, 'Usage: /devices &lt;KEY_CODE or KEY_ID&gt;');
      return;
    }
    const keyId = extractKeyIdFromArg(target);
    const list = deviceBindings.get(keyId) || [];
    const entry = licenseLedger.get(keyId);
    const maxDev = entry?.maxDevices ?? 1;
    if (list.length === 0) {
      await sendTelegramMessage(
        msg.chat.id,
        `Key <code>${escapeHtml(keyId)}</code>: 0/${maxDev} devices bound.`
      );
      return;
    }
    const lines = list.map(
      (d, idx) =>
        `${idx + 1}. ${escapeHtml(d.deviceLabel)} (Last seen: ${escapeHtml(d.lastSeenIso.slice(0, 10))})`
    );
    await sendTelegramMessage(
      msg.chat.id,
      [
        `<b>Bound Devices for <code>${escapeHtml(keyId)}</code> (${list.length}/${maxDev}):</b>`,
        ...lines,
      ].join('\n')
    );
    return;
  }

  if (cmd === '/resetdev') {
    const target = args[0];
    if (!target) {
      await sendTelegramMessage(msg.chat.id, 'Usage: /resetdev &lt;KEY_CODE or KEY_ID&gt;');
      return;
    }
    const keyId = extractKeyIdFromArg(target);
    deviceBindings.set(keyId, []);
    const entry = licenseLedger.get(keyId);
    if (entry) {
      entry.boundDevices = [];
      licenseLedger.set(keyId, entry);
    }
    saveLedger();
    await sendTelegramMessage(
      msg.chat.id,
      `Device bindings cleared for <code>${escapeHtml(keyId)}</code>. Customer can now activate on a new device.`
    );
    return;
  }

  if (cmd === '/revoke') {
    const target = args[0];
    if (!target) {
      await sendTelegramMessage(msg.chat.id, 'Usage: /revoke &lt;KEY_CODE or KEY_ID&gt;');
      return;
    }
    const keyId = extractKeyIdFromArg(target);
    revokedKeyIds.add(keyId);
    const existing = licenseLedger.get(keyId);
    if (existing) {
      existing.status = 'revoked';
      licenseLedger.set(keyId, existing);
    }
    saveLedger();
    await sendTelegramMessage(
      msg.chat.id,
      `Revoked license ID: <code>${escapeHtml(keyId)}</code>.`
    );
    return;
  }

  if (cmd === '/list') {
    const recent = Array.from(licenseLedger.values()).slice(-10).reverse();
    if (recent.length === 0) {
      await sendTelegramMessage(msg.chat.id, 'No license keys generated yet.');
      return;
    }
    const lines = recent.map((e) => {
      const bound = (deviceBindings.get(e.keyId) || []).length;
      return `• <code>${escapeHtml(e.keyCode)}</code> (${escapeHtml(e.status)} · ${bound}/${e.maxDevices} dev${e.note ? ` · ${escapeHtml(e.note)}` : ''})`;
    });
    await sendTelegramMessage(
      msg.chat.id,
      ['<b>Recent License Keys:</b>', ...lines].join('\n')
    );
  }
}

let pollingOffset = 0;
let pollingTimer: ReturnType<typeof setTimeout> | null = null;
let webhookActive = false;

async function startTelegramPollingIfReady(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || webhookActive) return;

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${token}/getUpdates?offset=${pollingOffset}&timeout=15`
    );
    if (res.ok) {
      const data = (await res.json()) as { ok: boolean; result?: TelegramUpdate[] };
      if (data.ok && Array.isArray(data.result)) {
        for (const upd of data.result) {
          pollingOffset = Math.max(pollingOffset, upd.update_id + 1);
          await handleTelegramUpdate(upd);
        }
      }
    } else if (res.status === 409) {
      webhookActive = true;
      return;
    }
  } catch {
    // Transient network retry
  }

  pollingTimer = setTimeout(() => {
    void startTelegramPollingIfReady();
  }, 2000);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Public License Verification + Device Binding Endpoint
  app.post('/api/licenses/verify', (req: Request, res: Response) => {
    const rawKey = typeof req.body?.licenseKey === 'string' ? req.body.licenseKey : '';
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
    const deviceLabel = typeof req.body?.deviceLabel === 'string' ? req.body.deviceLabel : '';
    const dryRun = Boolean(req.body?.dryRun);
    if (!rawKey.trim()) {
      res.status(400).json({ valid: false, reason: 'invalid', error: 'License key is required.' });
      return;
    }
    const result = verifyAndBindLicenseKey(rawKey, deviceId, deviceLabel, dryRun);
    res.json(result);
  });

  // Telegram Webhook Endpoint
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      res.status(503).json({ ok: false });
      return;
    }
    const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
    if (headerSecret !== getTelegramWebhookSecret()) {
      res.status(403).json({ ok: false });
      return;
    }
    res.status(200).json({ ok: true });
    await handleTelegramUpdate(req.body as TelegramUpdate);
  });

  // Admin: Generate License Key with Device Limit
  app.post('/api/admin/generate-key', requireAdminAuth, (req: Request, res: Response) => {
    const durationDays = Number(req.body?.durationDays ?? 30);
    const maxDevices = Number(req.body?.maxDevices ?? 1);
    const planName = typeof req.body?.planName === 'string' ? req.body.planName.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

    if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 36500) {
      res.status(400).json({ error: 'durationDays must be between 1 and 36500.' });
      return;
    }
    if (!Number.isFinite(maxDevices) || maxDevices < 1 || maxDevices > 50) {
      res.status(400).json({ error: 'maxDevices must be between 1 and 50.' });
      return;
    }

    const entry = generateSignedLicenseKey(durationDays, maxDevices, planName, note, 'admin-ui');
    res.json(entry);
  });

  // Admin: Reset Device Bindings for a Key
  app.post('/api/admin/reset-devices', requireAdminAuth, (req: Request, res: Response) => {
    const rawKeyId = typeof req.body?.keyId === 'string' ? req.body.keyId.trim().toUpperCase() : '';
    if (!rawKeyId || !/^[A-Z0-9_-]{4,64}$/.test(rawKeyId)) {
      res.status(400).json({ error: 'Invalid keyId.' });
      return;
    }
    deviceBindings.set(rawKeyId, []);
    const existing = licenseLedger.get(rawKeyId);
    if (existing) {
      existing.boundDevices = [];
      licenseLedger.set(rawKeyId, existing);
    }
    saveLedger();
    res.json({ ok: true, keyId: rawKeyId });
  });

  // Admin: Revoke Key
  app.post('/api/admin/revoke-key', requireAdminAuth, (req: Request, res: Response) => {
    const rawKeyId = typeof req.body?.keyId === 'string' ? req.body.keyId.trim().toUpperCase() : '';
    if (!rawKeyId || !/^[A-Z0-9_-]{4,64}$/.test(rawKeyId)) {
      res.status(400).json({ error: 'Invalid keyId.' });
      return;
    }
    revokedKeyIds.add(rawKeyId);
    const existing = licenseLedger.get(rawKeyId);
    if (existing) {
      existing.status = 'revoked';
      licenseLedger.set(rawKeyId, existing);
    }
    saveLedger();
    res.json({ ok: true, keyId: rawKeyId });
  });

  // Admin: Save Customer Public App URL (e.g. GitHub Pages URL) for Telegram Bot messages
  app.post('/api/admin/set-public-url', requireAdminAuth, (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.publicAppUrl === 'string' ? req.body.publicAppUrl.trim() : '';
    if (rawUrl) {
      try {
        configuredPublicUrl = normalizePublicAppUrl(rawUrl);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid URL format.' });
        return;
      }
    } else {
      configuredPublicUrl = '';
    }
    saveLedger();
    res.json({ ok: true, publicAppUrl: getCustomerAppUrl() });
  });

  // Admin: Telegram Bot & License Server Status
  app.get('/api/admin/bot-status', requireAdminAuth, (_req: Request, res: Response) => {
    const hasToken = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
    const hasAdminChat = getAllowedTelegramChatIds().size > 0;
    const hasCustomSecret = Boolean(process.env.LICENSE_SECRET?.trim());
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const webhookUrl = appUrl ? `${appUrl}/api/telegram/webhook` : '';
    const { publicJwkString } = getAsymmetricSigningKeys();

    const recentKeys = Array.from(licenseLedger.values())
      .slice(-30)
      .reverse()
      .map((e) => ({
        ...e,
        keyHash: e.keyHash || sha256Hex(e.keyCode),
        proof: e.proof || signKeyProof(e.keyCode),
        boundDevices: deviceBindings.get(e.keyId) || e.boundDevices || [],
      }));

    res.json({
      telegramBotConfigured: hasToken,
      telegramAdminConfigured: hasAdminChat,
      licenseSecretConfigured: hasCustomSecret,
      webhookUrl,
      customerAppUrl: getCustomerAppUrl(),
      licensePublicKeyJwk: publicJwkString,
      recentKeys,
    });
  });

  // Admin: Register Telegram Webhook
  app.post('/api/admin/telegram/register-webhook', requireAdminAuth, async (_req: Request, res: Response) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    if (!token) {
      res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN is not set in Secrets.' });
      return;
    }
    if (!appUrl || !appUrl.startsWith('https://')) {
      res.status(400).json({ error: 'APP_URL must be an HTTPS URL to register a webhook.' });
      return;
    }
    const webhookUrl = `${appUrl}/api/telegram/webhook`;
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: getTelegramWebhookSecret(),
          allowed_updates: ['message'],
        }),
      });
      const data = await tgRes.json();
      if (tgRes.ok && (data as { ok?: boolean }).ok) {
        webhookActive = true;
        if (pollingTimer) {
          clearTimeout(pollingTimer);
          pollingTimer = null;
        }
        res.json({ ok: true, webhookUrl });
      } else {
        res.status(400).json({ error: 'Telegram rejected webhook setup.', details: data });
      }
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook setup failed.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Unique Solar Design server listening on port ${PORT}`);
    if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      void startTelegramPollingIfReady();
    }
  });
}

void startServer();
