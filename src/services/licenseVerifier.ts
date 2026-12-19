import { SiteBranding } from '../types/solar';
import {
  batchSyncLicensesCloud,
  bindClaimSlotCloud,
  bindDeviceSlotCloud,
  getCloudLicenseDoc,
  getCloudPublicKeyJwk,
  syncSiteBrandingMetaCloud,
} from './cloudSync';

export interface ParsedLicenseInfo {
  validFormat: boolean;
  cleanedKey: string;
  keyId: string;
  planName: string;
  maxDevices: number;
  expiresAtIso: string;
  isExpired: boolean;
}

export interface LicenseVerifyResult {
  valid: boolean;
  reason?: 'invalid' | 'revoked' | 'expired' | 'device_limit' | 'unverified_offline';
  keyId?: string;
  planName?: string;
  maxDevices?: number;
  boundDeviceCount?: number;
  boundDeviceLabels?: string[];
  expiresAtIso?: string;
  error?: string;
}

export function parseLicenseInput(rawInput: string): {
  keyCode: string;
  proofSig?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { keyCode: '' };

  // Handle full 1-Click Open URL pasted into the input box
  if (trimmed.includes('://') || /[?&]key=/i.test(trimmed)) {
    try {
      const parsedUrl = new URL(
        trimmed.includes('://') ? trimmed : `https://example.com/${trimmed.replace(/^\//, '')}`
      );
      const urlKey = parsedUrl.searchParams.get('key');
      const urlSig = parsedUrl.searchParams.get('sig');
      if (urlKey) {
        return {
          keyCode: urlKey.trim().toUpperCase(),
          proofSig: urlSig ? urlSig.trim() : undefined,
        };
      }
    } catch {
      const keyMatch = trimmed.match(/[?&]key=([^&#\s]+)/i);
      const sigMatch = trimmed.match(/[?&]sig=([^&#\s]+)/i);
      if (keyMatch?.[1]) {
        return {
          keyCode: decodeURIComponent(keyMatch[1]).trim().toUpperCase(),
          proofSig: sigMatch?.[1] ? decodeURIComponent(sigMatch[1]).trim() : undefined,
        };
      }
    }
  }

  // Handle self-contained signed key: USD-...-SIG.<base64urlProof> (also accepts ~ or |)
  const sepMatch = trimmed.match(/^([^.~|\s]+)[.~|]([A-Za-z0-9_-]{20,})$/);
  if (sepMatch) {
    return {
      keyCode: sepMatch[1].trim().toUpperCase(),
      proofSig: sepMatch[2].trim(),
    };
  }

  return { keyCode: trimmed.toUpperCase() };
}

export function parseLicenseKeyFormat(rawKey: string): ParsedLicenseInfo {
  const extracted = parseLicenseInput(rawKey);
  const cleaned = extracted.keyCode;
  const parts = cleaned.split('-');

  let planCode = '';
  let expiryStamp = '';
  let maxDevices = 1;
  let keyId = '';
  let sig = '';

  if (parts.length === 5 && parts[0] === 'USD') {
    [, planCode, expiryStamp, keyId, sig] = parts;
  } else if (parts.length === 6 && parts[0] === 'USD') {
    const devTag = parts[3];
    if (!/^D\d{1,2}$/.test(devTag)) {
      return {
        validFormat: false,
        cleanedKey: cleaned,
        keyId: '',
        planName: '',
        maxDevices: 1,
        expiresAtIso: '',
        isExpired: false,
      };
    }
    maxDevices = Math.max(1, Math.min(50, Number(devTag.slice(1))));
    [, planCode, expiryStamp, , keyId, sig] = parts;
  } else {
    return {
      validFormat: false,
      cleanedKey: cleaned,
      keyId: '',
      planName: '',
      maxDevices: 1,
      expiresAtIso: '',
      isExpired: false,
    };
  }

  if (!/^[A-Z0-9]{4,16}$/.test(keyId) || !/^[A-F0-9]{10}$/.test(sig)) {
    return {
      validFormat: false,
      cleanedKey: cleaned,
      keyId: '',
      planName: '',
      maxDevices: 1,
      expiresAtIso: '',
      isExpired: false,
    };
  }

  let expiresAtIso = '2099-12-31T23:59:59.000Z';
  let isExpired = false;
  if (expiryStamp !== 'LIFE') {
    if (!/^\d{8}$/.test(expiryStamp)) {
      return {
        validFormat: false,
        cleanedKey: cleaned,
        keyId: '',
        planName: '',
        maxDevices: 1,
        expiresAtIso: '',
        isExpired: false,
      };
    }
    const y = Number(expiryStamp.slice(0, 4));
    const m = Number(expiryStamp.slice(4, 6)) - 1;
    const d = Number(expiryStamp.slice(6, 8));
    const expDate = new Date(Date.UTC(y, m, d, 23, 59, 59));
    if (Number.isNaN(expDate.getTime())) {
      return {
        validFormat: false,
        cleanedKey: cleaned,
        keyId: '',
        planName: '',
        maxDevices: 1,
        expiresAtIso: '',
        isExpired: false,
      };
    }
    expiresAtIso = expDate.toISOString();
    isExpired = expDate.getTime() < Date.now();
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
    validFormat: true,
    cleanedKey: cleaned,
    keyId,
    planName,
    maxDevices,
    expiresAtIso,
    isExpired,
  };
}

export async function computeSha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createCloudLicensePayload(
  durationDays: number,
  maxDevices: number,
  note: string
): Promise<{
  keyCode: string;
  keyId: string;
  keyHash: string;
  planName: string;
  durationDays: number;
  maxDevices: number;
  expiresAtIso: string;
  note: string;
}> {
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

  const idBytes = new Uint8Array(4);
  const sigBytes = new Uint8Array(5);
  window.crypto.getRandomValues(idBytes);
  window.crypto.getRandomValues(sigBytes);

  const toUpperHex = (arr: Uint8Array) =>
    Array.from(arr)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();

  const keyId = toUpperHex(idBytes);
  const sig = toUpperHex(sigBytes);
  const keyCode = `USD-${planCode}-${expiryStamp}-D${safeDevices}-${keyId}-${sig}`;
  const keyHash = await computeSha256Hex(keyCode);

  return {
    keyCode,
    keyId,
    keyHash,
    planName: safeDays >= 3650 ? 'Lifetime Pro' : `${safeDays}-Day Pro`,
    durationDays: safeDays,
    maxDevices: safeDevices,
    expiresAtIso: safeDays >= 3650 ? '2099-12-31T23:59:59.000Z' : expiryDate.toISOString(),
    note: note.trim().slice(0, 160),
  };
}

function base64UrlToUint8Array(b64url: string): Uint8Array<ArrayBuffer> {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const raw = window.atob(padded + '='.repeat(padLen));
  const buffer = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

async function verifyEcdsaProof(
  keyCode: string,
  proofSig?: string,
  publicJwkJson?: string
): Promise<boolean> {
  if (!proofSig || !publicJwkJson) return false;
  try {
    const jwk = JSON.parse(publicJwkJson) as JsonWebKey;
    const cryptoKey = await window.crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToUint8Array(proofSig.trim());
    const encoded = new TextEncoder().encode(keyCode.trim().toUpperCase());
    const dataBuf = new ArrayBuffer(encoded.byteLength);
    new Uint8Array(dataBuf).set(encoded);
    return await window.crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      cryptoKey,
      sigBytes,
      dataBuf
    );
  } catch {
    return false;
  }
}

export function isStaticHostedFrontend(): boolean {
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith('.github.io') ||
    host === 'github.io' ||
    Boolean(import.meta.env.VITE_STATIC_HOST === 'true')
  );
}

export function resolveApiUrl(path: string, backendBaseOverride?: string): string {
  const configuredBase = (
    backendBaseOverride ||
    import.meta.env.VITE_API_BASE_URL ||
    ''
  )
    .trim()
    .replace(/\/$/, '');
  if (configuredBase) return `${configuredBase}${path}`;
  return path;
}

function getUsableCrossOriginBackend(branding: SiteBranding): string {
  const envBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');
  if (envBase) return envBase;
  const cloudBackend = (branding.backendApiUrl || '').trim().replace(/\/$/, '');
  if (
    cloudBackend &&
    cloudBackend.startsWith('https://') &&
    !cloudBackend.includes('ais-dev-')
  ) {
    return cloudBackend;
  }
  return '';
}

export async function verifyLicenseUniversal(params: {
  licenseKey: string;
  proofSig?: string;
  deviceId: string;
  deviceLabel: string;
  branding: SiteBranding;
  strictDeviceCheck?: boolean;
}): Promise<LicenseVerifyResult> {
  const strictDeviceCheck = params.strictDeviceCheck !== false;
  const extractedInput = parseLicenseInput(params.licenseKey);
  const effectiveProofSig = params.proofSig || extractedInput.proofSig;
  const parsed = parseLicenseKeyFormat(extractedInput.keyCode);
  if (!parsed.validFormat) {
    return { valid: false, reason: 'invalid', error: 'Invalid license key format.' };
  }

  if (parsed.isExpired) {
    return {
      valid: false,
      reason: 'expired',
      keyId: parsed.keyId,
      expiresAtIso: parsed.expiresAtIso,
      error: `License expired on ${parsed.expiresAtIso.slice(0, 10)}. Please renew to continue.`,
    };
  }

  // 1. Try Express backend API when running on AI Studio / backend-connected host OR public non-preview backendApiUrl
  const crossOriginBackend = isStaticHostedFrontend()
    ? getUsableCrossOriginBackend(params.branding)
    : '';
  const canTryBackend = !isStaticHostedFrontend() || Boolean(crossOriginBackend);
  const verifyApiUrl = resolveApiUrl('/api/licenses/verify', crossOriginBackend);

  if (canTryBackend) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      const res = await fetch(verifyApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          licenseKey: parsed.cleanedKey,
          deviceId: params.deviceId,
          deviceLabel: params.deviceLabel,
          dryRun: true,
        }),
      });
      window.clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json()) as LicenseVerifyResult;
        if (!data.valid) {
          // If server specifically flagged device_limit, revoked, or expired, reject immediately.
          // If server returned 'invalid' (e.g. key generated directly on GitHub Pages with Cloud keyHash),
          // continue to Cloud Firestore verification below.
          if (data.reason && data.reason !== 'invalid') {
            return data;
          }
        } else {
          // Cross-check & atomically lock device slot in Cloud Firestore so AI Studio and GitHub Pages share one device lock
          try {
            const cloudDoc = await getCloudLicenseDoc(parsed.keyId);
            if (cloudDoc?.status === 'revoked') {
              return {
                valid: false,
                reason: 'revoked',
                keyId: parsed.keyId,
                error: 'This license key has been revoked by the administrator.',
              };
            }

            const effectiveMaxDevices =
              cloudDoc?.maxDevices || data.maxDevices || parsed.maxDevices;
            const slotRes = cloudDoc
              ? await bindDeviceSlotCloud(
                  parsed.keyId,
                  effectiveMaxDevices,
                  params.deviceId,
                  params.deviceLabel
                )
              : await bindClaimSlotCloud(
                  parsed.keyId,
                  effectiveMaxDevices,
                  params.deviceId,
                  params.deviceLabel
                );

            if (!slotRes.allowed) {
              return {
                valid: false,
                reason: 'device_limit',
                keyId: parsed.keyId,
                maxDevices: effectiveMaxDevices,
                boundDeviceCount: slotRes.boundCount,
                boundDeviceLabels: slotRes.boundLabels,
                error: `Device limit reached (${slotRes.boundCount}/${effectiveMaxDevices} devices). Already registered on: ${slotRes.boundLabels.join(', ')}.`,
              };
            }
          } catch {
            if (strictDeviceCheck) {
              return {
                valid: false,
                reason: 'unverified_offline',
                keyId: parsed.keyId,
                error:
                  'Unable to verify device lock with Cloud Firestore. Check your internet connection and try again.',
              };
            }
            throw new Error('Cloud device check failed during background verification.');
          }

          // Commit server-side device binding now that Cloud Firestore lock succeeded
          try {
            await fetch(verifyApiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                licenseKey: parsed.cleanedKey,
                deviceId: params.deviceId,
                deviceLabel: params.deviceLabel,
                dryRun: false,
              }),
            });
          } catch {
            // Non-blocking: Cloud Firestore slot already enforces cross-origin lock
          }

          return data;
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        err.message === 'Cloud device check failed during background verification.'
      ) {
        throw err;
      }
      // Fall through to serverless Firestore + ECDSA verification
    }
  }

  // 2. Serverless verification via Cloud Firestore + ECDSA P-256 (for GitHub Pages / VPN-free access)
  let cloudDoc: Awaited<ReturnType<typeof getCloudLicenseDoc>> = null;
  try {
    cloudDoc = await getCloudLicenseDoc(parsed.keyId);
  } catch {
    if (strictDeviceCheck) {
      return {
        valid: false,
        reason: 'unverified_offline',
        keyId: parsed.keyId,
        error:
          'Unable to reach Cloud License Server to verify device lock. Please check your internet connection.',
      };
    }
    throw new Error('Cloud license lookup failed during background verification.');
  }

  let hasValidEcdsaProof = await verifyEcdsaProof(
    parsed.cleanedKey,
    effectiveProofSig,
    params.branding.licensePublicKeyJwk
  );

  // If a proof signature was supplied but failed (e.g. stale/missing cached branding JWK), refresh from Cloud once
  if (!hasValidEcdsaProof && effectiveProofSig) {
    const freshJwk = await getCloudPublicKeyJwk();
    if (freshJwk && freshJwk !== params.branding.licensePublicKeyJwk) {
      hasValidEcdsaProof = await verifyEcdsaProof(parsed.cleanedKey, effectiveProofSig, freshJwk);
    }
  }

  if (cloudDoc) {
    if (cloudDoc.status === 'revoked') {
      return {
        valid: false,
        reason: 'revoked',
        keyId: parsed.keyId,
        error: 'This license key has been revoked by the administrator.',
      };
    }

    if (cloudDoc.expiresAtIso && new Date(cloudDoc.expiresAtIso).getTime() < Date.now()) {
      return {
        valid: false,
        reason: 'expired',
        keyId: parsed.keyId,
        expiresAtIso: cloudDoc.expiresAtIso,
        error: `License expired on ${cloudDoc.expiresAtIso.slice(0, 10)}. Please renew to continue.`,
      };
    }

    if (cloudDoc.keyHash) {
      const enteredHash = await computeSha256Hex(parsed.cleanedKey);
      if (enteredHash !== cloudDoc.keyHash) {
        return {
          valid: false,
          reason: 'invalid',
          error: 'Invalid license signature.',
        };
      }
    } else if (!hasValidEcdsaProof) {
      return {
        valid: false,
        reason: 'invalid',
        error: 'License verification requires 1-Click link or cloud key sync.',
      };
    }

    const effectiveMaxDevices = cloudDoc.maxDevices || parsed.maxDevices;
    try {
      const slotRes = await bindDeviceSlotCloud(
        parsed.keyId,
        effectiveMaxDevices,
        params.deviceId,
        params.deviceLabel
      );
      if (!slotRes.allowed) {
        return {
          valid: false,
          reason: 'device_limit',
          keyId: parsed.keyId,
          maxDevices: effectiveMaxDevices,
          boundDeviceCount: slotRes.boundCount,
          boundDeviceLabels: slotRes.boundLabels,
          error: `Device limit reached (${slotRes.boundCount}/${effectiveMaxDevices} devices). Already registered on: ${slotRes.boundLabels.join(', ')}.`,
        };
      }
    } catch {
      if (strictDeviceCheck) {
        return {
          valid: false,
          reason: 'unverified_offline',
          keyId: parsed.keyId,
          error:
            'Unable to lock this device in Cloud Firestore. Please check your internet connection and try again.',
        };
      }
      throw new Error('Cloud slot binding failed during background verification.');
    }

    return {
      valid: true,
      keyId: parsed.keyId,
      planName: cloudDoc.planName || parsed.planName,
      maxDevices: effectiveMaxDevices,
      expiresAtIso: cloudDoc.expiresAtIso || parsed.expiresAtIso,
    };
  }

  // Brand-new Telegram key verified via 1-Click ECDSA P-256 signature before Admin panel sync:
  // STILL enforces strict atomic device claim slot in Cloud Firestore so a 2nd device CANNOT reuse the same link!
  if (hasValidEcdsaProof) {
    try {
      const claimRes = await bindClaimSlotCloud(
        parsed.keyId,
        parsed.maxDevices,
        params.deviceId,
        params.deviceLabel
      );
      if (!claimRes.allowed) {
        return {
          valid: false,
          reason: 'device_limit',
          keyId: parsed.keyId,
          maxDevices: parsed.maxDevices,
          boundDeviceCount: claimRes.boundCount,
          boundDeviceLabels: claimRes.boundLabels,
          error: `Device limit reached (${claimRes.boundCount}/${parsed.maxDevices} devices). Already registered on: ${claimRes.boundLabels.join(', ')}.`,
        };
      }
    } catch {
      if (strictDeviceCheck) {
        return {
          valid: false,
          reason: 'unverified_offline',
          keyId: parsed.keyId,
          error:
            'Unable to lock this device in Cloud Firestore. Please check your internet connection and try again.',
        };
      }
      throw new Error('Cloud claim binding failed during background verification.');
    }

    return {
      valid: true,
      keyId: parsed.keyId,
      planName: parsed.planName,
      maxDevices: parsed.maxDevices,
      expiresAtIso: parsed.expiresAtIso,
    };
  }

  return {
    valid: false,
    reason: 'unverified_offline',
    keyId: parsed.keyId,
    error:
      'Unable to verify this key offline. Please open the 1-Click link from Telegram or ask Admin to sync keys in Admin Panel.',
  };
}

export interface ServerKeySyncItem {
  keyId: string;
  keyHash?: string;
  planName: string;
  durationDays: number;
  maxDevices: number;
  expiresAtIso: string;
  status: 'active' | 'revoked';
  note: string;
}

let syncQueueTail: Promise<unknown> = Promise.resolve();

export async function syncServerLicenseMetadataToCloud(params: {
  uid: string;
  recentKeys: ServerKeySyncItem[];
  cloudLicenses?: Array<{ keyId: string; keyHash?: string; status: 'active' | 'revoked' }>;
  customerAppUrl?: string;
  backendApiUrl?: string;
  licensePublicKeyJwk?: string;
  forceAllKeys?: boolean;
}): Promise<{ syncedKeys: number; syncedMeta: boolean }> {
  const runTask = async (): Promise<{ syncedKeys: number; syncedMeta: boolean }> => {
    const existingMap = new Map(
      (params.cloudLicenses || []).map((c) => [c.keyId, c])
    );

    const toSync = params.forceAllKeys
      ? params.recentKeys
      : params.recentKeys.filter((sk) => {
          const existing = existingMap.get(sk.keyId);
          return !existing || !existing.keyHash || existing.status !== sk.status;
        });

    if (toSync.length > 0) {
      await batchSyncLicensesCloud(
        toSync.map((k) => ({
          keyId: k.keyId,
          keyHash: k.keyHash,
          planName: k.planName,
          durationDays: k.durationDays,
          maxDevices: k.maxDevices,
          expiresAtIso: k.expiresAtIso,
          status: k.status,
          note: k.note,
        })),
        params.uid
      );
    }

    let syncedMeta = false;
    if (params.licensePublicKeyJwk || params.customerAppUrl || params.backendApiUrl) {
      await syncSiteBrandingMetaCloud(
        {
          customerAppUrl: params.customerAppUrl || undefined,
          backendApiUrl: params.backendApiUrl || undefined,
          licensePublicKeyJwk: params.licensePublicKeyJwk || undefined,
        },
        params.uid
      );
      syncedMeta = true;
    }

    return { syncedKeys: toSync.length, syncedMeta };
  };

  const next = syncQueueTail.then(runTask, runTask);
  syncQueueTail = next.catch(() => undefined);
  return next;
}
