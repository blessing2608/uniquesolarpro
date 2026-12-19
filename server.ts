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
let firebaseApiKey = '';
let firebaseDatabaseId = '(default)';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    firebaseProjectId = typeof raw.projectId === 'string' ? raw.projectId : '';
    firebaseApiKey = typeof raw.apiKey === 'string' ? raw.apiKey : '';
    firebaseDatabaseId =
      typeof raw.firestoreDatabaseId === 'string' && raw.firestoreDatabaseId.trim()
        ? raw.firestoreDatabaseId.trim()
        : '(default)';
  } catch {
    firebaseProjectId = '';
  }
}

if (firebaseProjectId && getApps().length === 0) {
  initializeApp({ projectId: firebaseProjectId });
}

const ADMIN_EMAIL = 'solartechse3@gmail.com';
const PORT = 3000;

let persistedFallbackSecret = '';
const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
function getLicenseSecret(): string {
  const configured = process.env.LICENSE_SECRET?.trim();
  if (configured && configured.length >= 8) return configured;
  if (persistedFallbackSecret && persistedFallbackSecret.length >= 32) {
    return persistedFallbackSecret;
  }
  persistedFallbackSecret = RUNTIME_FALLBACK_SECRET;
  return persistedFallbackSecret;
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

interface AuthorizedBotChat {
  chatId: string;
  username?: string;
  displayName: string;
  addedAtIso: string;
  addedVia: 'invite_link' | 'admin_cmd';
}

const DATA_DIR = path.resolve(__dirname, '.data');
const LEDGER_FILE = path.resolve(DATA_DIR, 'licenses_ledger.json');

const licenseLedger = new Map<string, GeneratedLicenseEntry>();
const revokedKeyIds = new Set<string>();
const deviceBindings = new Map<string, BoundDevice[]>();
const authorizedBotChats = new Map<string, AuthorizedBotChat>();
const notifiedRequestIds = new Set<string>();
let configuredPublicUrl = '';
let botInviteToken = crypto.randomBytes(12).toString('hex');
let openBotLinkGenMode = false;
let cachedBotUsername = '';

function loadLedger(): void {
  try {
    if (fs.existsSync(LEDGER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf-8'));
      if (typeof parsed.publicAppUrl === 'string') {
        configuredPublicUrl = parsed.publicAppUrl;
      }
      if (typeof parsed.fallbackSecret === 'string' && parsed.fallbackSecret.length >= 32) {
        persistedFallbackSecret = parsed.fallbackSecret;
      }
      if (typeof parsed.botInviteToken === 'string' && /^[a-f0-9]{16,64}$/i.test(parsed.botInviteToken)) {
        botInviteToken = parsed.botInviteToken;
      }
      if (typeof parsed.openBotLinkGenMode === 'boolean') {
        openBotLinkGenMode = parsed.openBotLinkGenMode;
      }
      if (Array.isArray(parsed.authorizedBotChats)) {
        for (const item of parsed.authorizedBotChats as AuthorizedBotChat[]) {
          if (item && typeof item.chatId === 'string' && item.chatId.trim()) {
            authorizedBotChats.set(item.chatId.trim(), item);
          }
        }
      }
      if (Array.isArray(parsed.notifiedRequestIds)) {
        for (const id of (parsed.notifiedRequestIds as string[]).slice(-300)) {
          if (typeof id === 'string' && id) {
            notifiedRequestIds.add(id);
          }
        }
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
      JSON.stringify(
        {
          publicAppUrl: configuredPublicUrl,
          fallbackSecret: process.env.LICENSE_SECRET?.trim() ? undefined : persistedFallbackSecret || undefined,
          botInviteToken,
          openBotLinkGenMode,
          authorizedBotChats: Array.from(authorizedBotChats.values()),
          notifiedRequestIds: Array.from(notifiedRequestIds).slice(-300),
          entries,
          revokedIds,
          bindings,
        },
        null,
        2
      ),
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

function isPreviewAppUrl(rawUrl: string): boolean {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    return hostname.startsWith('ais-dev-');
  } catch {
    return false;
  }
}

function getCustomerAppUrl(): string {
  const custom = configuredPublicUrl.trim().replace(/\/+$/, '');
  if (custom && (custom.startsWith('https://') || custom.startsWith('http://')) && !isPreviewAppUrl(custom)) {
    return custom;
  }
  const publicEnvUrl = (process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (publicEnvUrl && !isPreviewAppUrl(publicEnvUrl)) {
    return publicEnvUrl;
  }
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && !isPreviewAppUrl(envUrl)) {
    return envUrl;
  }
  return custom || envUrl;
}

let lastFirestoreUrlSyncAt = 0;

async function syncCustomerAppUrlFromFirestore(force = false): Promise<string> {
  if (!firebaseProjectId || !firebaseApiKey) {
    return getCustomerAppUrl();
  }
  const now = Date.now();
  if (!force && now - lastFirestoreUrlSyncAt < 30_000 && configuredPublicUrl && !isPreviewAppUrl(configuredPublicUrl)) {
    return getCustomerAppUrl();
  }
  lastFirestoreUrlSyncAt = now;

  try {
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firebaseDatabaseId)}/documents/siteSettings/branding?key=${encodeURIComponent(firebaseApiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(endpoint, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return getCustomerAppUrl();

    const doc = (await res.json()) as {
      fields?: {
        customerAppUrl?: { stringValue?: string };
        telegramBotUsername?: { stringValue?: string };
      };
    };

    const rawUrl = doc.fields?.customerAppUrl?.stringValue?.trim() || '';
    if (rawUrl && !isPreviewAppUrl(rawUrl)) {
      try {
        const normalized = normalizePublicAppUrl(rawUrl);
        if (normalized && normalized !== configuredPublicUrl) {
          configuredPublicUrl = normalized;
          saveLedger();
          console.log(`[Firestore] Synced customerAppUrl: ${normalized}`);
        }
      } catch {
        // Ignore malformed URL in Firestore
      }
    }

    const rawBotUsername = doc.fields?.telegramBotUsername?.stringValue?.trim().replace(/^@/, '') || '';
    if (rawBotUsername && !cachedBotUsername) {
      cachedBotUsername = rawBotUsername;
    }
  } catch {
    // Non-blocking fallback
  }

  return getCustomerAppUrl();
}

async function ensureCustomerAppUrlLoaded(): Promise<string> {
  const current = configuredPublicUrl.trim().replace(/\/+$/, '');
  if (current && !isPreviewAppUrl(current)) {
    return current;
  }
  return await syncCustomerAppUrlFromFirestore(true);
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
      : safeDays === 365
        ? 'PRO1Y'
        : safeDays === 90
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
  const cleaned = stripProofFromRawKey(rawKey);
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

  const dayCodeMatch = planCode.match(/^PRO(\d+)D$/);
  const planName =
    planCode === 'LIFE'
      ? 'Lifetime Pro'
      : planCode === 'PRO1Y'
        ? '1-Year Pro'
        : planCode === 'PRO90'
          ? '90-Day Pro'
          : dayCodeMatch
            ? `${dayCodeMatch[1]}-Day Pro`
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

async function getTelegramBotUsername(): Promise<string> {
  if (cachedBotUsername) return cachedBotUsername;
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return '';
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; result?: { username?: string } };
      if (data.ok && data.result?.username) {
        cachedBotUsername = data.result.username.replace(/^@/, '');
        return cachedBotUsername;
      }
    }
  } catch {
    // Ignore transient Telegram lookup error
  }
  return '';
}

async function getBotInviteLink(): Promise<string> {
  const uname = await getTelegramBotUsername();
  if (!uname) return '';
  return `https://t.me/${uname}?start=gen_${botInviteToken}`;
}

async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: Record<string, unknown>
): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error(`[Telegram] sendMessage failed (${res.status}): ${errBody.slice(0, 300)}`);
    }
  } catch (err) {
    console.error('[Telegram] sendMessage network error:', err instanceof Error ? err.message : err);
  }
}

async function answerTelegramCallback(callbackQueryId: string, text?: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        ...(text ? { text } : {}),
      }),
    });
  } catch {
    // Ignore callback ack failure
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

interface CustomerRequestNotifyPayload {
  requestId: string;
  requestType: 'solar_panel' | 'inverter' | 'other';
  brandModel: string;
  messageText: string;
  customerName: string;
  licenseKeyId: string;
  planName: string;
  deviceLabel: string;
  attachmentName: string;
  attachmentMime: '' | 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  attachmentDataUrl: string;
}

async function sendEquipmentRequestToTelegram(
  payload: CustomerRequestNotifyPayload
): Promise<{ sent: boolean; alreadySent?: boolean; recipients: number }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return { sent: false, recipients: 0 };

  if (payload.requestId && notifiedRequestIds.has(payload.requestId)) {
    return { sent: true, alreadySent: true, recipients: 0 };
  }

  const adminIds = Array.from(getAllowedTelegramChatIds());
  const targetChatIds =
    adminIds.length > 0
      ? adminIds
      : Array.from(authorizedBotChats.keys());

  if (targetChatIds.length === 0) {
    return { sent: false, recipients: 0 };
  }

  const typeLabel =
    payload.requestType === 'inverter'
      ? 'Inverter'
      : payload.requestType === 'other'
        ? 'Panel / Inverter / Other'
        : 'Solar Panel';

  const lines = [
    '<b>New Customer Brand Request</b>',
    `Type: <b>${escapeHtml(typeLabel)}</b>`,
    `Brand / Model: <b>${escapeHtml(payload.brandModel.slice(0, 120))}</b>`,
    payload.customerName ? `Customer: ${escapeHtml(payload.customerName.slice(0, 80))}` : '',
    payload.licenseKeyId
      ? `License: <code>${escapeHtml(payload.licenseKeyId.slice(0, 64))}</code>${payload.planName ? ` (${escapeHtml(payload.planName.slice(0, 60))})` : ''}`
      : '',
    payload.deviceLabel ? `Device: ${escapeHtml(payload.deviceLabel.slice(0, 80))}` : '',
    payload.messageText ? `\nNote:\n${escapeHtml(payload.messageText.slice(0, 750))}` : '',
  ].filter(Boolean);

  const captionHtml = lines.join('\n').slice(0, 1000);

  const dataUrlMatch = payload.attachmentDataUrl.match(
    /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/
  );

  let delivered = 0;
  for (const chatId of targetChatIds) {
    try {
      if (dataUrlMatch) {
        const mime = dataUrlMatch[1];
        const buffer = Buffer.from(dataUrlMatch[2], 'base64');
        const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
        const safeFileName = (payload.attachmentName || `datasheet.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);

        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('caption', captionHtml);
        form.append('parse_mode', 'HTML');
        const blob = new Blob([buffer], { type: mime });

        if (mime === 'application/pdf') {
          form.append('document', blob, safeFileName.endsWith('.pdf') ? safeFileName : `${safeFileName}.pdf`);
          const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
            method: 'POST',
            body: form,
          });
          if (res.ok) {
            delivered++;
            continue;
          }
        } else {
          form.append('photo', blob, safeFileName);
          const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
            method: 'POST',
            body: form,
          });
          if (res.ok) {
            delivered++;
            continue;
          }
        }
      }

      await sendTelegramMessage(chatId, captionHtml);
      delivered++;
    } catch {
      await sendTelegramMessage(chatId, `${captionHtml}\n\n(View attachment inside Admin & Bot panel)`);
      delivered++;
    }
  }

  if (delivered > 0 && payload.requestId) {
    notifiedRequestIds.add(payload.requestId);
    saveLedger();
  }

  return { sent: delivered > 0, recipients: delivered };
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; username?: string; first_name?: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number; username?: string; first_name?: string };
    message?: {
      chat: { id: number; username?: string; first_name?: string };
    };
    data?: string;
  };
}

function stripProofFromRawKey(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (trimmed.includes('://') || /[?&]key=/i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed.includes('://') ? trimmed : `https://example.com/${trimmed.replace(/^\//, '')}`);
      const urlKey = parsedUrl.searchParams.get('key');
      if (urlKey) return urlKey.trim().split(/[. ~|]/)[0].toUpperCase();
    } catch {
      const match = trimmed.match(/[?&]key=([^&#\s]+)/i);
      if (match?.[1]) return decodeURIComponent(match[1]).trim().split(/[. ~|]/)[0].toUpperCase();
    }
  }
  return trimmed.split(/[. ~|]/)[0].trim().toUpperCase();
}

function extractKeyIdFromArg(rawArg: string): string {
  const target = stripProofFromRawKey(rawArg);
  const parts = target.split('-');
  if (parts.length === 5 && parts[0] === 'USD') return parts[3];
  if (parts.length === 6 && parts[0] === 'USD') return parts[4];
  return target;
}

const BOT_QUICK_KEYBOARD = {
  inline_keyboard: [
    [
      { text: '30 Days (1 Dev)', callback_data: 'gen:30:1' },
      { text: '40 Days (1 Dev)', callback_data: 'gen:40:1' },
    ],
    [
      { text: '90 Days (1 Dev)', callback_data: 'gen:90:1' },
      { text: '120 Days (1 Dev)', callback_data: 'gen:120:1' },
    ],
    [
      { text: '1 Year (1 Dev)', callback_data: 'gen:365:1' },
      { text: 'Lifetime (1 Dev)', callback_data: 'gen:36500:1' },
    ],
    [
      { text: '30 Days (2 Dev)', callback_data: 'gen:30:2' },
      { text: 'Recent Keys', callback_data: 'list_recent' },
    ],
  ],
};

function getDirectActivateUrl(entry: GeneratedLicenseEntry, resolvedAppUrl?: string): string {
  const appUrl = (resolvedAppUrl ?? getCustomerAppUrl()).trim().replace(/\/+$/, '');
  if (!appUrl) return '';
  const proofParam = entry.proof ? `&sig=${encodeURIComponent(entry.proof)}` : '';
  return `${appUrl}/?key=${encodeURIComponent(entry.keyCode)}${proofParam}`;
}

function buildKeyReplyKeyboard(entry: GeneratedLicenseEntry, resolvedAppUrl?: string): Record<string, unknown> {
  const directActivateUrl = getDirectActivateUrl(entry, resolvedAppUrl);
  const rows = [];
  if (directActivateUrl && directActivateUrl.startsWith('https://') && !isPreviewAppUrl(directActivateUrl)) {
    rows.push([{ text: '1-Click Activate (Open App)', url: directActivateUrl }]);
  }
  rows.push(...BOT_QUICK_KEYBOARD.inline_keyboard);
  return { inline_keyboard: rows };
}

function formatGeneratedKeyMessage(entry: GeneratedLicenseEntry, resolvedAppUrl?: string): string {
  const appUrl = (resolvedAppUrl ?? getCustomerAppUrl()).trim().replace(/\/+$/, '');
  const directActivateUrl = getDirectActivateUrl(entry, appUrl);
  const instantSignedKey = entry.proof ? `${entry.keyCode}.${entry.proof}` : entry.keyCode;

  return [
    '<b>New License Key Generated</b>',
    '',
    '<b>Instant Key (Copy &amp; Paste — works even if Admin is offline):</b>',
    `<code>${escapeHtml(instantSignedKey)}</code>`,
    '',
    `Short Key ID: <code>${escapeHtml(entry.keyCode)}</code>`,
    `Plan: ${escapeHtml(entry.planName)}`,
    `Device Limit: ${entry.maxDevices} device${entry.maxDevices > 1 ? 's' : ''}`,
    `Expires: ${entry.durationDays >= 3650 ? 'Lifetime' : escapeHtml(entry.expiresAtIso.slice(0, 10))}`,
    entry.note ? `Customer: ${escapeHtml(entry.note)}` : '',
    appUrl ? `\nWebsite: ${escapeHtml(appUrl)}` : '',
    directActivateUrl ? `1-Click Open: ${escapeHtml(directActivateUrl)}` : '',
  ]
    .filter((line) => line !== undefined && line !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function verifyBotInviteToken(candidate: string): boolean {
  const clean = candidate.trim().toLowerCase();
  if (!clean || clean.length !== botInviteToken.length) return false;
  try {
    return crypto.timingSafeEqual(
      Buffer.from(clean, 'utf-8'),
      Buffer.from(botInviteToken.toLowerCase(), 'utf-8')
    );
  } catch {
    return false;
  }
}

async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const allowedAdminIds = getAllowedTelegramChatIds();

  // Handle Inline Keyboard Quick-Gen Button Taps
  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat?.id ?? cq.from.id;
    const chatIdStr = String(chatId);
    const isPrimaryAdmin = allowedAdminIds.has(chatIdStr);
    const isAuthorized =
      openBotLinkGenMode || isPrimaryAdmin || authorizedBotChats.has(chatIdStr);

    if (!isAuthorized) {
      await answerTelegramCallback(cq.id, 'Access denied. Use Staff Bot Link.');
      return;
    }

    const data = cq.data || '';
    if (data.startsWith('gen:')) {
      const [, daysStr, devStr] = data.split(':');
      const days = Math.max(1, Math.min(36500, Number(daysStr) || 30));
      const devices = Math.max(1, Math.min(50, Number(devStr) || 1));
      const senderTag = cq.from.username
        ? `@${cq.from.username}`
        : cq.from.first_name || chatIdStr;
      const [appUrl] = await Promise.all([ensureCustomerAppUrlLoaded()]);
      const entry = generateSignedLicenseKey(
        days,
        devices,
        days >= 3650 ? 'Lifetime Pro' : `${days}-Day Pro`,
        `TG:${senderTag}`,
        'telegram'
      );
      await answerTelegramCallback(cq.id, `Generated ${entry.planName}`);
      await sendTelegramMessage(
        chatId,
        formatGeneratedKeyMessage(entry, appUrl),
        buildKeyReplyKeyboard(entry, appUrl)
      );
      return;
    }

    if (data === 'list_recent') {
      await answerTelegramCallback(cq.id);
      const recent = Array.from(licenseLedger.values()).slice(-10).reverse();
      if (recent.length === 0) {
        await sendTelegramMessage(chatId, 'No license keys generated yet.');
        return;
      }
      const lines = recent.map((e) => {
        const bound = (deviceBindings.get(e.keyId) || []).length;
        return `• <code>${escapeHtml(e.keyCode)}</code> (${escapeHtml(e.status)} · ${bound}/${e.maxDevices} dev${e.note ? ` · ${escapeHtml(e.note)}` : ''})`;
      });
      await sendTelegramMessage(chatId, ['<b>Recent License Keys:</b>', ...lines].join('\n'));
      return;
    }

    await answerTelegramCallback(cq.id);
    return;
  }

  const msg = update.message;
  if (!msg || !msg.text) return;

  const chatIdStr = String(msg.chat.id);
  const text = msg.text.trim();
  const [rawCmd, ...args] = text.split(/\s+/);
  const cmd = rawCmd.split('@')[0].toLowerCase();

  const isPrimaryAdmin = allowedAdminIds.has(chatIdStr);
  let isAuthorized = openBotLinkGenMode || isPrimaryAdmin || authorizedBotChats.has(chatIdStr);

  // Handle Deep-Link Bot Authorization: /start gen_<botInviteToken>
  if (cmd === '/start' && args[0] && args[0].startsWith('gen_')) {
    const candidate = args[0].slice(4);
    if (verifyBotInviteToken(candidate)) {
      const displayName = [msg.chat.first_name, msg.chat.username ? `@${msg.chat.username}` : '']
        .filter(Boolean)
        .join(' ')
        .trim() || `Chat ${chatIdStr}`;
      authorizedBotChats.set(chatIdStr, {
        chatId: chatIdStr,
        username: msg.chat.username,
        displayName,
        addedAtIso: new Date().toISOString(),
        addedVia: 'invite_link',
      });
      saveLedger();
      isAuthorized = true;

      await sendTelegramMessage(
        msg.chat.id,
        [
          '<b>Bot Access Unlocked!</b>',
          `Account: ${escapeHtml(displayName)} (<code>${escapeHtml(chatIdStr)}</code>)`,
          'You can now tap the buttons below or use <code>/gen30</code>, <code>/gen40</code>, <code>/gen90</code>, <code>/gen120</code>, <code>/gen365</code>, <code>/genlife</code>, or <code>/gen 30 2 Note</code>.',
        ].join('\n'),
        BOT_QUICK_KEYBOARD
      );
      return;
    }
  }

  if (cmd === '/start' || cmd === '/help' || cmd === '/id') {
    const appUrl = await ensureCustomerAppUrlLoaded();
    const authStatus = isPrimaryAdmin
      ? 'Primary Admin'
      : openBotLinkGenMode
        ? 'Authorized (Open Bot Link Mode)'
        : isAuthorized
          ? 'Authorized Generator Account'
          : `Not authorized yet (Chat ID: <code>${escapeHtml(chatIdStr)}</code>). Open the Bot Gen Link from Admin Panel or ask Admin to run /botlink.`;

    await sendTelegramMessage(
      msg.chat.id,
      [
        '<b>Unique Solar Design — License Bot</b>',
        `Chat ID: <code>${escapeHtml(chatIdStr)}</code>`,
        `Status: ${authStatus}`,
        appUrl ? `Website URL: ${escapeHtml(appUrl)}` : '',
        '',
        '<b>Commands:</b>',
        '/gen30 [note] — 30-day key (1 device)',
        '/gen40 [note] — 40-day key (1 device)',
        '/gen90 [note] — 90-day key (1 device)',
        '/gen120 [note] — 120-day key (1 device)',
        '/gen365 [note] — 1-year key (1 device)',
        '/genlife [note] — Lifetime key (1 device)',
        '/gen &lt;days&gt; [devices] [note] — Custom days &amp; devices (e.g. /gen 30 2 SolarCo)',
        '/devices &lt;KEY_OR_ID&gt; — Check bound devices',
        '/list — Recent keys',
        isPrimaryAdmin ? '/botlink — Get multi-account Bot Gen Link' : '',
        isPrimaryAdmin ? '/openbot on|off — Allow any account via plain bot link' : '',
        isPrimaryAdmin ? '/seturl &lt;https://user.github.io/repo&gt; — Set customer link' : '',
        isPrimaryAdmin ? '/resetdev &lt;KEY_OR_ID&gt; — Reset device lock' : '',
        isPrimaryAdmin ? '/revoke &lt;KEY_OR_ID&gt; — Revoke key' : '',
      ]
        .filter(Boolean)
        .join('\n'),
      isAuthorized ? BOT_QUICK_KEYBOARD : undefined
    );
    return;
  }

  if (!isAuthorized) {
    await sendTelegramMessage(
      msg.chat.id,
      [
        `Access denied for Chat ID <code>${escapeHtml(chatIdStr)}</code>.`,
        'To generate keys from this account:',
        '1. Open the <b>Bot Gen Link</b> from Admin &amp; Bot panel (or type <code>/botlink</code> in Admin Telegram chat), OR',
        '2. Ask Admin to enable <b>Open Bot Mode</b> in Admin &amp; Bot panel (or send <code>/openbot on</code>).',
      ].join('\n')
    );
    return;
  }

  // Admin-only commands
  if (cmd === '/botlink' || cmd === '/rotateinvite' || cmd === '/openbot' || cmd === '/allow' || cmd === '/disallow' || cmd === '/seturl' || cmd === '/resetdev' || cmd === '/revoke') {
    if (!isPrimaryAdmin) {
      await sendTelegramMessage(
        msg.chat.id,
        'Only Primary Admin (TELEGRAM_ADMIN_CHAT_ID) can run configuration/revoke commands.'
      );
      return;
    }
  }

  if (cmd === '/botlink') {
    const link = await getBotInviteLink();
    await sendTelegramMessage(
      msg.chat.id,
      link
        ? [
            '<b>Multi-Account Bot Generator Link:</b>',
            `${escapeHtml(link)}`,
            '',
            'Forward or open this link from ANY Telegram account and tap <b>Start</b> to enable /gen on that account.',
          ].join('\n')
        : `Invite parameter: <code>?start=gen_${escapeHtml(botInviteToken)}</code>`
    );
    return;
  }

  if (cmd === '/rotateinvite') {
    botInviteToken = crypto.randomBytes(12).toString('hex');
    saveLedger();
    const link = await getBotInviteLink();
    await sendTelegramMessage(
      msg.chat.id,
      `Invite token rotated.\nNew link: ${escapeHtml(link || `?start=gen_${botInviteToken}`)}`
    );
    return;
  }

  if (cmd === '/openbot') {
    const flag = (args[0] || '').toLowerCase();
    if (flag === 'on' || flag === 'true') {
      openBotLinkGenMode = true;
      saveLedger();
      await sendTelegramMessage(
        msg.chat.id,
        'Open Bot Mode is now <b>ON</b>: any Telegram account opening the bot link can generate license keys.'
      );
      return;
    }
    if (flag === 'off' || flag === 'false') {
      openBotLinkGenMode = false;
      saveLedger();
      await sendTelegramMessage(
        msg.chat.id,
        'Open Bot Mode is now <b>OFF</b>: only Admin and accounts opened via the Bot Invite Link can generate keys.'
      );
      return;
    }
    await sendTelegramMessage(
      msg.chat.id,
      `Open Bot Mode is currently <b>${openBotLinkGenMode ? 'ON' : 'OFF'}</b>.\nUsage: <code>/openbot on</code> or <code>/openbot off</code>`
    );
    return;
  }

  if (cmd === '/allow' && args[0]) {
    const targetId = args[0].trim();
    if (/^-?\d{4,20}$/.test(targetId)) {
      authorizedBotChats.set(targetId, {
        chatId: targetId,
        displayName: `Chat ${targetId}`,
        addedAtIso: new Date().toISOString(),
        addedVia: 'admin_cmd',
      });
      saveLedger();
      await sendTelegramMessage(msg.chat.id, `Authorized Chat ID <code>${escapeHtml(targetId)}</code>.`);
    }
    return;
  }

  if (cmd === '/disallow' && args[0]) {
    const targetId = args[0].trim();
    authorizedBotChats.delete(targetId);
    saveLedger();
    await sendTelegramMessage(msg.chat.id, `Removed Chat ID <code>${escapeHtml(targetId)}</code>.`);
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

  if (
    cmd === '/gen30' ||
    cmd === '/gen40' ||
    cmd === '/gen90' ||
    cmd === '/gen120' ||
    cmd === '/gen365' ||
    cmd === '/genlife' ||
    cmd === '/gen'
  ) {
    let days = 30;
    let devices = 1;
    let noteParts = args;

    if (cmd === '/gen40') days = 40;
    else if (cmd === '/gen90') days = 90;
    else if (cmd === '/gen120') days = 120;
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
    const appUrl = await ensureCustomerAppUrlLoaded();
    const entry = generateSignedLicenseKey(
      days,
      devices,
      days >= 3650 ? 'Lifetime Pro' : `${days}-Day Pro`,
      note,
      'telegram'
    );

    await sendTelegramMessage(
      msg.chat.id,
      formatGeneratedKeyMessage(entry, appUrl),
      buildKeyReplyKeyboard(entry, appUrl)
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
let pollingInFlight = false;
let webhookActive = false;
let lastTransportCheckAt = 0;

function stopPollingLoop(): void {
  if (pollingTimer) {
    clearTimeout(pollingTimer);
    pollingTimer = null;
  }
}

function scheduleNextPoll(delayMs = 1500): void {
  stopPollingLoop();
  if (webhookActive) return;
  pollingTimer = setTimeout(() => {
    void startTelegramPollingIfReady();
  }, delayMs);
}

async function isWebhookEndpointReachable(webhookUrl: string): Promise<{
  reachable: boolean;
  reason?: string;
}> {
  try {
    const parsed = new URL(webhookUrl);
    if (parsed.hostname.startsWith('ais-dev-')) {
      return {
        reachable: false,
        reason:
          'AI Studio preview URLs (ais-dev-*) require browser sign-in and redirect Telegram POSTs to /__cookie_check.html. Live Polling mode must be used instead.',
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const probeRes = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (probeRes.status === 403 || probeRes.status === 200) {
      return { reachable: true };
    }
    return {
      reachable: false,
      reason: `Endpoint returned HTTP ${probeRes.status} (redirect/proxy blocked) instead of reaching the bot webhook handler.`,
    };
  } catch (err) {
    return {
      reachable: false,
      reason: err instanceof Error ? err.message : 'Unable to reach webhook URL.',
    };
  }
}

async function getTelegramWebhookStatus(): Promise<{
  url: string;
  lastErrorMessage: string;
  pendingUpdateCount: number;
}> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return { url: '', lastErrorMessage: '', pendingUpdateCount: 0 };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { url: '', lastErrorMessage: '', pendingUpdateCount: 0 };
    const data = (await res.json()) as {
      ok?: boolean;
      result?: { url?: string; last_error_message?: string; pending_update_count?: number };
    };
    return {
      url: data.result?.url || '',
      lastErrorMessage: data.result?.last_error_message || '',
      pendingUpdateCount: Number(data.result?.pending_update_count || 0),
    };
  } catch {
    return { url: '', lastErrorMessage: '', pendingUpdateCount: 0 };
  }
}

async function clearTelegramWebhookAndStartPolling(): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drop_pending_updates: false }),
    });
    const data = (await res.json()) as { ok?: boolean };
    if (res.ok && data.ok) {
      webhookActive = false;
      scheduleNextPoll(250);
      return true;
    }
  } catch {
    // Ignore transient network failure
  }
  return false;
}

async function bootstrapTelegramTransport(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return;
  lastTransportCheckAt = Date.now();
  const info = await getTelegramWebhookStatus();
  if (info.url) {
    const reach = await isWebhookEndpointReachable(info.url);
    if (!reach.reachable) {
      console.warn(
        `[Telegram] Existing webhook "${info.url}" is unreachable (${reach.reason || 'blocked'}). Switching to Live Polling mode...`
      );
      await clearTelegramWebhookAndStartPolling();
      return;
    }
    webhookActive = true;
    stopPollingLoop();
    console.log(`[Telegram] Verified reachable webhook mode active: ${info.url}`);
    return;
  }
  webhookActive = false;
  scheduleNextPoll(200);
}

async function startTelegramPollingIfReady(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || webhookActive || pollingInFlight) return;
  pollingInFlight = true;

  try {
    const allowed = encodeURIComponent(JSON.stringify(['message', 'callback_query']));
    const res = await fetch(
      `https://api.telegram.org/bot${token}/getUpdates?offset=${pollingOffset}&timeout=15&allowed_updates=${allowed}`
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
      // A webhook is registered on Telegram; verify if it's an unreachable preview URL and clear it automatically
      if (Date.now() - lastTransportCheckAt > 15_000) {
        pollingInFlight = false;
        await bootstrapTelegramTransport();
        return;
      }
      webhookActive = true;
      pollingInFlight = false;
      stopPollingLoop();
      return;
    }
  } catch {
    // Transient network retry
  }

  pollingInFlight = false;
  scheduleNextPoll(1500);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const isAllowedPublicOrigin = (originHeader: string | undefined): string | null => {
    if (!originHeader) return null;
    try {
      const u = new URL(originHeader);
      const customerUrl = getCustomerAppUrl();
      if (customerUrl) {
        try {
          if (new URL(customerUrl).origin === u.origin) return u.origin;
        } catch {
          // Ignore malformed customer URL
        }
      }
      if (
        u.hostname.endsWith('.github.io') ||
        u.hostname.endsWith('.run.app') ||
        u.hostname === 'localhost' ||
        u.hostname === '127.0.0.1'
      ) {
        return u.origin;
      }
    } catch {
      return null;
    }
    return null;
  };

  // Public License Verification + Device Binding Endpoint (supports CORS for GitHub Pages)
  app.options('/api/licenses/verify', (req: Request, res: Response) => {
    const allowedOrigin = isAllowedPublicOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    res.status(204).end();
  });

  app.post('/api/licenses/verify', (req: Request, res: Response) => {
    const allowedOrigin = isAllowedPublicOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }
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

  // Customer Request Telegram Notification Route (same-origin or GitHub Pages cross-origin allowlist)
  const requestRateLimits = new Map<string, { count: number; resetAt: number }>();

  app.options('/api/requests/notify', (req: Request, res: Response) => {
    const allowedOrigin = isAllowedPublicOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    res.status(204).end();
  });

  app.post('/api/requests/notify', async (req: Request, res: Response) => {
    const allowedOrigin = isAllowedPublicOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
    const now = Date.now();
    const bucket = requestRateLimits.get(clientIp);
    if (bucket && bucket.resetAt > now) {
      if (bucket.count >= 6) {
        res.status(429).json({ ok: false, error: 'Too many requests. Please wait a few minutes.' });
        return;
      }
      bucket.count += 1;
    } else {
      requestRateLimits.set(clientIp, { count: 1, resetAt: now + 10 * 60_000 });
    }

    const body = req.body as Partial<CustomerRequestNotifyPayload> | undefined;
    const brandModel = typeof body?.brandModel === 'string' ? body.brandModel.trim().slice(0, 120) : '';
    const requestId = typeof body?.requestId === 'string' ? body.requestId.trim().slice(0, 128) : '';
    if (!brandModel || !requestId || !/^[a-zA-Z0-9_-]+$/.test(requestId)) {
      res.status(400).json({ ok: false, error: 'Invalid request payload.' });
      return;
    }

    const result = await sendEquipmentRequestToTelegram({
      requestId,
      requestType:
        body?.requestType === 'inverter'
          ? 'inverter'
          : body?.requestType === 'other'
            ? 'other'
            : 'solar_panel',
      brandModel,
      messageText: typeof body?.messageText === 'string' ? body.messageText.trim().slice(0, 1200) : '',
      customerName: typeof body?.customerName === 'string' ? body.customerName.trim().slice(0, 80) : '',
      licenseKeyId: typeof body?.licenseKeyId === 'string' ? body.licenseKeyId.trim().slice(0, 64) : '',
      planName: typeof body?.planName === 'string' ? body.planName.trim().slice(0, 60) : '',
      deviceLabel: typeof body?.deviceLabel === 'string' ? body.deviceLabel.trim().slice(0, 80) : '',
      attachmentName: typeof body?.attachmentName === 'string' ? body.attachmentName.trim().slice(0, 120) : '',
      attachmentMime:
        body?.attachmentMime === 'image/jpeg' ||
        body?.attachmentMime === 'image/png' ||
        body?.attachmentMime === 'image/webp' ||
        body?.attachmentMime === 'application/pdf'
          ? body.attachmentMime
          : '',
      attachmentDataUrl:
        typeof body?.attachmentDataUrl === 'string' ? body.attachmentDataUrl.slice(0, 750000) : '',
    });

    res.json({ ok: true, ...result });
  });

  // Admin: Trigger Telegram Alert for Pending Customer Request from Firestore Inbox
  app.post('/api/admin/requests/notify-telegram', requireAdminAuth, async (req: Request, res: Response) => {
    const body = req.body as Partial<CustomerRequestNotifyPayload> | undefined;
    const brandModel = typeof body?.brandModel === 'string' ? body.brandModel.trim().slice(0, 120) : '';
    const requestId = typeof body?.requestId === 'string' ? body.requestId.trim().slice(0, 128) : '';
    if (!brandModel || !requestId) {
      res.status(400).json({ error: 'requestId and brandModel are required.' });
      return;
    }
    const result = await sendEquipmentRequestToTelegram({
      requestId,
      requestType:
        body?.requestType === 'inverter'
          ? 'inverter'
          : body?.requestType === 'other'
            ? 'other'
            : 'solar_panel',
      brandModel,
      messageText: typeof body?.messageText === 'string' ? body.messageText.trim().slice(0, 1200) : '',
      customerName: typeof body?.customerName === 'string' ? body.customerName.trim().slice(0, 80) : '',
      licenseKeyId: typeof body?.licenseKeyId === 'string' ? body.licenseKeyId.trim().slice(0, 64) : '',
      planName: typeof body?.planName === 'string' ? body.planName.trim().slice(0, 60) : '',
      deviceLabel: typeof body?.deviceLabel === 'string' ? body.deviceLabel.trim().slice(0, 80) : '',
      attachmentName: typeof body?.attachmentName === 'string' ? body.attachmentName.trim().slice(0, 120) : '',
      attachmentMime:
        body?.attachmentMime === 'image/jpeg' ||
        body?.attachmentMime === 'image/png' ||
        body?.attachmentMime === 'image/webp' ||
        body?.attachmentMime === 'application/pdf'
          ? body.attachmentMime
          : '',
      attachmentDataUrl:
        typeof body?.attachmentDataUrl === 'string' ? body.attachmentDataUrl.slice(0, 750000) : '',
    });
    res.json({ ok: true, ...result });
  });

  // Admin: Configure Multi-Account Telegram Bot Link Access
  app.post('/api/admin/bot-access', requireAdminAuth, async (req: Request, res: Response) => {
    if (typeof req.body?.openBotLinkGenMode === 'boolean') {
      openBotLinkGenMode = req.body.openBotLinkGenMode;
    }
    if (req.body?.rotateInvite === true) {
      botInviteToken = crypto.randomBytes(12).toString('hex');
    }
    if (typeof req.body?.removeChatId === 'string' && req.body.removeChatId.trim()) {
      authorizedBotChats.delete(req.body.removeChatId.trim());
    }
    saveLedger();
    res.json({
      ok: true,
      openBotLinkGenMode,
      botInviteToken,
      botInviteLink: await getBotInviteLink(),
      authorizedBotChats: Array.from(authorizedBotChats.values()),
    });
  });

  function resolveBackendOrigin(req?: Request): string {
    const envPublic = (process.env.PUBLIC_BACKEND_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envPublic && !isPreviewAppUrl(envPublic)) {
      return envPublic;
    }
    if (req) {
      const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || req.protocol;
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      if (
        host &&
        !host.startsWith('localhost') &&
        !host.startsWith('127.0.0.1') &&
        !host.endsWith('.github.io') &&
        !host.startsWith('ais-dev-')
      ) {
        return `${forwardedProto === 'http' ? 'http' : 'https'}://${host}`;
      }
    }
    return envPublic;
  }

  // Admin: Telegram Bot & License Server Status
  app.get('/api/admin/bot-status', requireAdminAuth, async (req: Request, res: Response) => {
    const hasToken = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
    const hasAdminChat = getAllowedTelegramChatIds().size > 0;
    const hasCustomSecret = Boolean(process.env.LICENSE_SECRET?.trim());
    const appUrl = resolveBackendOrigin(req);
    const webhookUrl = appUrl ? `${appUrl}/api/telegram/webhook` : '';
    const { publicJwkString } = getAsymmetricSigningKeys();
    const [botUsername, tgWebhook, resolvedCustomerUrl] = await Promise.all([
      hasToken ? getTelegramBotUsername() : Promise.resolve(''),
      hasToken
        ? getTelegramWebhookStatus()
        : Promise.resolve({ url: '', lastErrorMessage: '', pendingUpdateCount: 0 }),
      ensureCustomerAppUrlLoaded(),
    ]);
    const botInviteLink = botUsername ? `https://t.me/${botUsername}?start=gen_${botInviteToken}` : '';
    const transportMode = !hasToken
      ? 'unconfigured'
      : tgWebhook.url
        ? tgWebhook.url.includes('ais-dev-')
          ? 'broken_webhook'
          : 'webhook'
        : 'polling';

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
      transportMode,
      activeWebhookUrl: tgWebhook.url,
      telegramLastError: tgWebhook.lastErrorMessage,
      pendingUpdateCount: tgWebhook.pendingUpdateCount,
      customerAppUrl: resolvedCustomerUrl,
      configuredPublicAppUrl: configuredPublicUrl,
      publicBackendUrl: appUrl,
      licensePublicKeyJwk: publicJwkString,
      botUsername,
      botInviteToken,
      botInviteLink,
      openBotLinkGenMode,
      authorizedBotChats: Array.from(authorizedBotChats.values()),
      recentKeys,
    });
  });

  // Admin: Switch Telegram Bot to Live Polling Mode (clears any broken webhook)
  app.post('/api/admin/telegram/enable-polling', requireAdminAuth, async (_req: Request, res: Response) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN is not set in Secrets.' });
      return;
    }
    const ok = await clearTelegramWebhookAndStartPolling();
    if (ok) {
      res.json({ ok: true, mode: 'polling' });
    } else {
      res.status(500).json({ error: 'Failed to clear Telegram webhook and start polling.' });
    }
  });

  // Admin: Register Telegram Webhook (only when endpoint is publicly reachable without proxy auth)
  app.post('/api/admin/telegram/register-webhook', requireAdminAuth, async (req: Request, res: Response) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const appUrl = resolveBackendOrigin(req);
    if (!token) {
      res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN is not set in Secrets.' });
      return;
    }
    if (!appUrl || !appUrl.startsWith('https://')) {
      res.status(400).json({ error: 'A public HTTPS URL is required to register a webhook.' });
      return;
    }
    const webhookUrl = `${appUrl}/api/telegram/webhook`;
    const reach = await isWebhookEndpointReachable(webhookUrl);
    if (!reach.reachable) {
      await clearTelegramWebhookAndStartPolling();
      res.status(400).json({
        error:
          'AI Studio preview URL (ais-dev-*) blocks external Telegram webhooks. Live Polling Mode has been enabled instead so your Bot works immediately!',
        mode: 'polling',
        reason: reach.reason,
      });
      return;
    }

    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: getTelegramWebhookSecret(),
          allowed_updates: ['message', 'callback_query'],
        }),
      });
      const data = await tgRes.json();
      if (tgRes.ok && (data as { ok?: boolean }).ok) {
        webhookActive = true;
        stopPollingLoop();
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
    void syncCustomerAppUrlFromFirestore(true);
    if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      void bootstrapTelegramTransport();
    }
  });
}

void startServer();
