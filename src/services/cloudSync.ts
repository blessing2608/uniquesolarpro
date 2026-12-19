import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_INVERTERS, DEFAULT_SOLAR_PANELS } from '../data/defaults';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  EquipmentRequest,
  EquipmentRequestType,
  Inverter,
  LicenseRecord,
  SiteBranding,
  SolarPanel,
  ViberContact,
} from '../types/solar';

export const ADMIN_EMAIL = 'solartechse3@gmail.com';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `item_${Date.now()}`;
}

function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function toPanelDoc(panel: SolarPanel, uid: string) {
  return {
    manufacturer: clampString(panel.manufacturer || 'Custom', 80),
    model: clampString(panel.model || 'Solar Panel', 120),
    pmaxW: Number(panel.pmaxW) || 500,
    vocV: Number(panel.vocV) || 45,
    vmpV: Number(panel.vmpV) || 38,
    iscA: Number(panel.iscA) || 13,
    impA: Number(panel.impA) || 12,
    tempCoeffVocPct: Number(panel.tempCoeffVocPct) || -0.26,
    tempCoeffVmpPct: Number(panel.tempCoeffVmpPct) || -0.34,
    tempCoeffPmaxPct: Number(panel.tempCoeffPmaxPct) || -0.3,
    cellType: clampString(panel.cellType || 'Mono-Si', 60),
    isPublic: true,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

function sanitizeNumList(
  list: number[] | undefined,
  maxLen: number,
  minVal: number,
  maxVal: number,
  integer = false
): number[] | undefined {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  const cleaned = list
    .slice(0, maxLen)
    .map((n) => {
      const val = Number(n);
      if (Number.isNaN(val)) return minVal;
      const clamped = Math.max(minVal, Math.min(maxVal, integer ? Math.round(val) : val));
      return clamped;
    });
  return cleaned.length > 0 ? cleaned : undefined;
}

function toInverterDoc(inv: Inverter, uid: string) {
  const mpptMinV = Number(inv.mpptMinV) || 150;
  const mpptMaxV = Math.max(mpptMinV, Number(inv.mpptMaxV) || 850);
  const mpptCount = Math.max(1, Math.min(64, Math.round(Number(inv.mpptCount) || 2)));

  const stringsList = sanitizeNumList(inv.stringsPerMpptList, mpptCount, 1, 32, true);
  const impList = sanitizeNumList(inv.maxImpPerMpptList, mpptCount, 0.1, 500, false);
  const iscList = sanitizeNumList(inv.maxIscPerMpptList, mpptCount, 0.1, 600, false);

  const docData: Record<string, unknown> = {
    manufacturer: clampString(inv.manufacturer || 'Custom', 80),
    model: clampString(inv.model || 'Inverter', 120),
    acPowerKw: Number(inv.acPowerKw) || 10,
    maxDcPowerW: Number(inv.maxDcPowerW) || 15000,
    maxDcVoltageV: Number(inv.maxDcVoltageV) || 1000,
    startVoltageV: Number(inv.startVoltageV) || mpptMinV,
    mpptMinV,
    mpptMaxV,
    nominalDcVoltageV: Number(inv.nominalDcVoltageV) || 600,
    mpptCount,
    stringsPerMppt: Math.max(1, Math.min(32, Math.round(Number(inv.stringsPerMppt) || 1))),
    maxImpPerMpptA: Number(inv.maxImpPerMpptA) || 15,
    maxIscPerMpptA: Number(inv.maxIscPerMpptA) || 20,
    phase:
      inv.phase === '1-Phase'
        ? '1-Phase'
        : inv.phase === 'On Grid'
          ? 'On Grid'
          : '3-Phase',
    isPublic: true,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  if (stringsList) docData.stringsPerMpptList = stringsList;
  if (impList) docData.maxImpPerMpptList = impList;
  if (iscList) docData.maxIscPerMpptList = iscList;

  return docData;
}

export function subscribeSolarPanels(
  onData: (panels: SolarPanel[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'solarPanels';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: SolarPanel[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          manufacturer: String(data.manufacturer || ''),
          model: String(data.model || ''),
          pmaxW: Number(data.pmaxW || 0),
          vocV: Number(data.vocV || 0),
          vmpV: Number(data.vmpV || 0),
          iscA: Number(data.iscA || 0),
          impA: Number(data.impA || 0),
          tempCoeffVocPct: Number(data.tempCoeffVocPct || -0.26),
          tempCoeffVmpPct: Number(data.tempCoeffVmpPct || -0.34),
          tempCoeffPmaxPct: Number(data.tempCoeffPmaxPct || -0.3),
          cellType: typeof data.cellType === 'string' ? data.cellType : 'Mono-Si',
        };
      });
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeInverters(
  onData: (inverters: Inverter[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'inverters';
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: Inverter[] = snap.docs.map((d) => {
        const data = d.data();
        const parseOptList = (val: unknown): number[] | undefined => {
          if (!Array.isArray(val) || val.length === 0) return undefined;
          const nums = val.map((x) => Number(x)).filter((n) => !Number.isNaN(n) && n > 0);
          return nums.length > 0 ? nums : undefined;
        };
        return {
          id: d.id,
          manufacturer: String(data.manufacturer || ''),
          model: String(data.model || ''),
          acPowerKw: Number(data.acPowerKw || 0),
          maxDcPowerW: Number(data.maxDcPowerW || 0),
          maxDcVoltageV: Number(data.maxDcVoltageV || 0),
          startVoltageV: Number(data.startVoltageV || 0),
          mpptMinV: Number(data.mpptMinV || 0),
          mpptMaxV: Number(data.mpptMaxV || 0),
          nominalDcVoltageV: Number(data.nominalDcVoltageV || 0),
          mpptCount: Number(data.mpptCount || 1),
          stringsPerMppt: Number(data.stringsPerMppt || 1),
          stringsPerMpptList: parseOptList(data.stringsPerMpptList),
          maxImpPerMpptA: Number(data.maxImpPerMpptA || 15),
          maxImpPerMpptList: parseOptList(data.maxImpPerMpptList),
          maxIscPerMpptA: Number(data.maxIscPerMpptA || 20),
          maxIscPerMpptList: parseOptList(data.maxIscPerMpptList),
          phase:
            data.phase === '1-Phase'
              ? '1-Phase'
              : data.phase === 'On Grid'
                ? 'On Grid'
                : '3-Phase',
        };
      });
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeSiteBranding(
  onData: (branding: SiteBranding | null) => void
): () => void {
  const path = 'siteSettings/branding';
  return onSnapshot(
    doc(db, 'siteSettings', 'branding'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      const rawViber = Array.isArray(data.viberContacts) ? data.viberContacts : [];
      const viberContacts: ViberContact[] = rawViber
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          label: typeof item.label === 'string' ? item.label : '',
          phone: typeof item.phone === 'string' ? item.phone : '',
        }))
        .filter((v) => v.phone.trim().length >= 3);

      onData({
        brandName: typeof data.brandName === 'string' ? data.brandName : 'Unique Solar Design',
        logoDataUrl: typeof data.logoDataUrl === 'string' ? data.logoDataUrl : '',
        requireLicenseForUsers:
          data.requireLicenseForUsers !== undefined
            ? Boolean(data.requireLicenseForUsers)
            : true,
        telegramBotUsername:
          typeof data.telegramBotUsername === 'string' ? data.telegramBotUsername : '',
        viberContacts,
        customerAppUrl: typeof data.customerAppUrl === 'string' ? data.customerAppUrl : '',
        backendApiUrl: typeof data.backendApiUrl === 'string' ? data.backendApiUrl : '',
        licensePublicKeyJwk:
          typeof data.licensePublicKeyJwk === 'string' ? data.licensePublicKeyJwk : '',
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function getCloudPublicKeyJwk(): Promise<string> {
  try {
    const snap = await getDoc(doc(db, 'siteSettings', 'branding'));
    if (!snap.exists()) return '';
    const val = snap.data().licensePublicKeyJwk;
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

export function subscribeAdminLicenses(
  isAdmin: boolean,
  onData: (records: LicenseRecord[]) => void
): () => void {
  if (!isAdmin) return () => {};
  const path = 'licenses';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: LicenseRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          keyId: String(data.keyId || d.id),
          keyHash: typeof data.keyHash === 'string' ? data.keyHash : undefined,
          planName: String(data.planName || ''),
          durationDays: Number(data.durationDays || 30),
          maxDevices: typeof data.maxDevices === 'number' ? data.maxDevices : 1,
          expiresAtIso: String(data.expiresAtIso || ''),
          status: data.status === 'revoked' ? 'revoked' : 'active',
          note: typeof data.note === 'string' ? data.note : '',
          createdBy: String(data.createdBy || ''),
        };
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function upsertSolarPanelCloud(panel: SolarPanel, uid: string): Promise<void> {
  const docId = sanitizeId(panel.id);
  const path = `solarPanels/${docId}`;
  try {
    await setDoc(doc(db, 'solarPanels', docId), toPanelDoc(panel, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSolarPanelCloud(panelId: string): Promise<void> {
  const docId = sanitizeId(panelId);
  const path = `solarPanels/${docId}`;
  try {
    await deleteDoc(doc(db, 'solarPanels', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchUploadSolarPanelsCloud(
  panels: SolarPanel[],
  replaceAll: boolean,
  existingIds: string[],
  uid: string
): Promise<void> {
  const path = 'solarPanels';
  try {
    const ops: Array<{ type: 'set' | 'delete'; id: string; data?: ReturnType<typeof toPanelDoc> }> = [];
    if (replaceAll) {
      for (const oldId of existingIds) {
        ops.push({ type: 'delete', id: sanitizeId(oldId) });
      }
    }
    for (const p of panels) {
      const id = sanitizeId(p.id);
      ops.push({ type: 'set', id, data: toPanelDoc(p, uid) });
    }
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        const ref = doc(db, 'solarPanels', op.id);
        if (op.type === 'delete') batch.delete(ref);
        else if (op.data) batch.set(ref, op.data);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertInverterCloud(inv: Inverter, uid: string): Promise<void> {
  const docId = sanitizeId(inv.id);
  const path = `inverters/${docId}`;
  try {
    await setDoc(doc(db, 'inverters', docId), toInverterDoc(inv, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteInverterCloud(inverterId: string): Promise<void> {
  const docId = sanitizeId(inverterId);
  const path = `inverters/${docId}`;
  try {
    await deleteDoc(doc(db, 'inverters', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchUploadInvertersCloud(
  inverters: Inverter[],
  replaceAll: boolean,
  existingIds: string[],
  uid: string
): Promise<void> {
  const path = 'inverters';
  try {
    const ops: Array<{ type: 'set' | 'delete'; id: string; data?: ReturnType<typeof toInverterDoc> }> = [];
    if (replaceAll) {
      for (const oldId of existingIds) {
        ops.push({ type: 'delete', id: sanitizeId(oldId) });
      }
    }
    for (const inv of inverters) {
      const id = sanitizeId(inv.id);
      ops.push({ type: 'set', id, data: toInverterDoc(inv, uid) });
    }
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        const ref = doc(db, 'inverters', op.id);
        if (op.type === 'delete') batch.delete(ref);
        else if (op.data) batch.set(ref, op.data);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedDefaultsToCloud(uid: string): Promise<void> {
  const batch = writeBatch(db);
  try {
    for (const p of DEFAULT_SOLAR_PANELS) {
      batch.set(doc(db, 'solarPanels', sanitizeId(p.id)), toPanelDoc(p, uid));
    }
    for (const inv of DEFAULT_INVERTERS) {
      batch.set(doc(db, 'inverters', sanitizeId(inv.id)), toInverterDoc(inv, uid));
    }
    const brandingRef = doc(db, 'siteSettings', 'branding');
    const existingBranding = await getDoc(brandingRef);
    if (!existingBranding.exists()) {
      batch.set(brandingRef, {
        brandName: 'Unique Solar Design',
        logoDataUrl: '',
        requireLicenseForUsers: true,
        telegramBotUsername: '',
        viberContacts: [],
        isPublic: true,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedDefaults');
  }
}

export async function saveSiteBrandingCloud(
  settings: SiteBranding,
  uid: string
): Promise<void> {
  const path = 'siteSettings/branding';
  try {
    const sanitizedViber: ViberContact[] = (settings.viberContacts || [])
      .map((item) => ({
        label: clampString(item.label || '', 40),
        phone: clampString(item.phone || '', 32),
      }))
      .filter((item) => item.phone.length >= 3)
      .slice(0, 50);

    const payload: Record<string, unknown> = {
      brandName: clampString(settings.brandName || 'Unique Solar Design', 80),
      logoDataUrl: settings.logoDataUrl.slice(0, 250000),
      requireLicenseForUsers: Boolean(settings.requireLicenseForUsers),
      telegramBotUsername: clampString(settings.telegramBotUsername || '', 64),
      viberContacts: sanitizedViber,
      isPublic: true,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };
    if (settings.customerAppUrl !== undefined) {
      payload.customerAppUrl = clampString(settings.customerAppUrl, 300);
    }
    if (settings.backendApiUrl !== undefined) {
      payload.backendApiUrl = clampString(settings.backendApiUrl, 300);
    }
    if (settings.licensePublicKeyJwk !== undefined) {
      payload.licensePublicKeyJwk = clampString(settings.licensePublicKeyJwk, 300);
    }

    await setDoc(doc(db, 'siteSettings', 'branding'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncSiteBrandingMetaCloud(
  patch: { customerAppUrl?: string; backendApiUrl?: string; licensePublicKeyJwk?: string },
  uid: string
): Promise<void> {
  const path = 'siteSettings/branding';
  try {
    const ref = doc(db, 'siteSettings', 'branding');
    const snap = await getDoc(ref);
    const prev = snap.exists() ? snap.data() : {};

    const nextCustomerUrl =
      patch.customerAppUrl !== undefined
        ? clampString(patch.customerAppUrl, 300)
        : typeof prev.customerAppUrl === 'string'
          ? clampString(prev.customerAppUrl, 300)
          : '';
    const nextBackendUrl =
      patch.backendApiUrl !== undefined
        ? clampString(patch.backendApiUrl, 300)
        : typeof prev.backendApiUrl === 'string'
          ? clampString(prev.backendApiUrl, 300)
          : '';
    const nextPublicKey =
      patch.licensePublicKeyJwk !== undefined
        ? clampString(patch.licensePublicKeyJwk, 300)
        : typeof prev.licensePublicKeyJwk === 'string'
          ? clampString(prev.licensePublicKeyJwk, 300)
          : '';

    // Skip no-op write if already synced
    if (
      snap.exists() &&
      prev.customerAppUrl === nextCustomerUrl &&
      prev.backendApiUrl === nextBackendUrl &&
      prev.licensePublicKeyJwk === nextPublicKey
    ) {
      return;
    }

    const safeViber: ViberContact[] = (Array.isArray(prev.viberContacts) ? prev.viberContacts : [])
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        label: clampString(typeof item.label === 'string' ? item.label : '', 40),
        phone: clampString(typeof item.phone === 'string' ? item.phone : '', 32),
      }))
      .filter((item) => item.phone.length >= 3)
      .slice(0, 50);

    await setDoc(ref, {
      brandName:
        typeof prev.brandName === 'string' && prev.brandName.trim()
          ? clampString(prev.brandName, 80)
          : 'Unique Solar Design',
      logoDataUrl: typeof prev.logoDataUrl === 'string' ? prev.logoDataUrl.slice(0, 250000) : '',
      requireLicenseForUsers:
        prev.requireLicenseForUsers !== undefined ? Boolean(prev.requireLicenseForUsers) : true,
      telegramBotUsername:
        typeof prev.telegramBotUsername === 'string' ? clampString(prev.telegramBotUsername, 64) : '',
      viberContacts: safeViber,
      customerAppUrl: nextCustomerUrl,
      backendApiUrl: nextBackendUrl,
      licensePublicKeyJwk: nextPublicKey,
      isPublic: true,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveLicenseRecordCloud(
  record: Omit<LicenseRecord, 'createdBy'>,
  uid: string
): Promise<void> {
  const docId = sanitizeId(record.keyId);
  const path = `licenses/${docId}`;
  const docRef = doc(db, 'licenses', docId);
  try {
    await runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(docRef);
      const nextMax = Math.max(1, Math.min(50, Math.round(record.maxDevices || 1)));
      const nextStatus = record.status === 'revoked' ? 'revoked' : 'active';
      const nextNote = clampString(record.note || '', 160);
      const nextHash = record.keyHash ? clampString(record.keyHash, 64) : undefined;

      if (existingSnap.exists()) {
        const existingData = existingSnap.data();
        if (
          existingData.maxDevices === nextMax &&
          existingData.status === nextStatus &&
          (existingData.note || '') === nextNote &&
          (!nextHash || existingData.keyHash === nextHash)
        ) {
          return;
        }
        const updatePayload: Record<string, unknown> = {
          maxDevices: nextMax,
          status: nextStatus,
          note: nextNote,
          updatedAt: serverTimestamp(),
        };
        if (nextHash) {
          updatePayload.keyHash = nextHash;
        }
        tx.update(docRef, updatePayload);
        return;
      }

      const payload: Record<string, unknown> = {
        keyId: clampString(record.keyId, 64),
        planName: clampString(record.planName || 'Pro License', 60),
        durationDays: Math.max(1, Math.min(36500, Math.round(record.durationDays))),
        maxDevices: nextMax,
        expiresAtIso: clampString(record.expiresAtIso, 40),
        status: nextStatus,
        note: nextNote,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (nextHash) {
        payload.keyHash = nextHash;
      }
      tx.set(docRef, payload);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function batchSyncLicensesCloud(
  records: Array<Omit<LicenseRecord, 'createdBy'>>,
  uid: string
): Promise<void> {
  if (records.length === 0) return;
  try {
    // Deduplicate incoming records by sanitized keyId to prevent duplicate writes in the same transaction
    const uniqueByDocId = new Map<string, Omit<LicenseRecord, 'createdBy'>>();
    for (const rec of records) {
      uniqueByDocId.set(sanitizeId(rec.keyId), rec);
    }
    const dedupedRecords = Array.from(uniqueByDocId.entries());

    for (let i = 0; i < dedupedRecords.length; i += 50) {
      const chunk = dedupedRecords.slice(i, i + 50);
      await runTransaction(db, async (tx) => {
        const snaps = await Promise.all(
          chunk.map(([docId]) => tx.get(doc(db, 'licenses', docId)))
        );

        chunk.forEach(([docId, rec], idx) => {
          const ref = doc(db, 'licenses', docId);
          const snap = snaps[idx];
          const nextMax = Math.max(1, Math.min(50, Math.round(rec.maxDevices || 1)));
          const nextStatus = rec.status === 'revoked' ? 'revoked' : 'active';
          const nextNote = clampString(rec.note || '', 160);
          const nextHash = rec.keyHash ? clampString(rec.keyHash, 64) : undefined;

          if (snap.exists()) {
            const existingData = snap.data();
            if (
              existingData.maxDevices === nextMax &&
              existingData.status === nextStatus &&
              (existingData.note || '') === nextNote &&
              (!nextHash || existingData.keyHash === nextHash)
            ) {
              return;
            }
            const updatePayload: Record<string, unknown> = {
              maxDevices: nextMax,
              status: nextStatus,
              note: nextNote,
              updatedAt: serverTimestamp(),
            };
            if (nextHash) {
              updatePayload.keyHash = nextHash;
            }
            tx.update(ref, updatePayload);
          } else {
            const payload: Record<string, unknown> = {
              keyId: clampString(rec.keyId, 64),
              planName: clampString(rec.planName || 'Pro License', 60),
              durationDays: Math.max(1, Math.min(36500, Math.round(rec.durationDays))),
              maxDevices: nextMax,
              expiresAtIso: clampString(rec.expiresAtIso, 40),
              status: nextStatus,
              note: nextNote,
              createdBy: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (nextHash) {
              payload.keyHash = nextHash;
            }
            tx.set(ref, payload);
          }
        });
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'licenses');
  }
}

export async function revokeLicenseRecordCloud(keyId: string): Promise<void> {
  const docId = sanitizeId(keyId);
  const path = `licenses/${docId}`;
  try {
    await updateDoc(doc(db, 'licenses', docId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface CloudLicenseDoc {
  keyId: string;
  planName: string;
  durationDays: number;
  maxDevices: number;
  keyHash?: string;
  expiresAtIso: string;
  status: 'active' | 'revoked';
}

export async function getCloudLicenseDoc(keyId: string): Promise<CloudLicenseDoc | null> {
  const docId = sanitizeId(keyId);
  const path = `licenses/${docId}`;
  try {
    const snap = await getDoc(doc(db, 'licenses', docId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      keyId: String(data.keyId || docId),
      planName: String(data.planName || 'Pro License'),
      durationDays: Number(data.durationDays || 30),
      maxDevices: Math.max(1, Math.min(50, Number(data.maxDevices || 1))),
      keyHash: typeof data.keyHash === 'string' ? data.keyHash : undefined,
      expiresAtIso: String(data.expiresAtIso || ''),
      status: data.status === 'revoked' ? 'revoked' : 'active',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function checkFirestoreLicenseStatus(
  keyId: string
): Promise<'active' | 'revoked' | 'not_found'> {
  const docData = await getCloudLicenseDoc(keyId);
  if (!docData) return 'not_found';
  return docData.status === 'revoked' ? 'revoked' : 'active';
}

export async function bindDeviceSlotCloud(
  keyId: string,
  maxDevices: number,
  deviceId: string,
  deviceLabel: string
): Promise<{
  allowed: boolean;
  boundCount: number;
  boundLabels: string[];
}> {
  const docId = sanitizeId(keyId);
  const safeMax = Math.max(1, Math.min(50, Math.round(maxDevices)));
  const cleanDeviceId = deviceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const cleanLabel = clampString(deviceLabel || 'Web Browser', 80);

  const licSlotRefs = Array.from({ length: safeMax }, (_, i) =>
    doc(db, 'licenses', docId, 'slots', String(i + 1))
  );
  const claimSlotRefs = Array.from({ length: safeMax }, (_, i) =>
    doc(db, 'licenseClaims', docId, 'slots', String(i + 1))
  );

  return runTransaction(db, async (tx) => {
    const [licSnaps, claimSnaps] = await Promise.all([
      Promise.all(licSlotRefs.map((ref) => tx.get(ref))),
      Promise.all(claimSlotRefs.map((ref) => tx.get(ref))),
    ]);

    const boundMap = new Map<string, string>();
    let myLicSlotIndex = -1;
    let firstEmptyLicSlotIndex = -1;

    licSnaps.forEach((snap, idx) => {
      if (!snap.exists()) {
        if (firstEmptyLicSlotIndex === -1) {
          firstEmptyLicSlotIndex = idx;
        }
        return;
      }
      const data = snap.data();
      const devId = String(data.deviceId || '');
      const label = String(data.deviceLabel || 'Device');
      if (devId) {
        boundMap.set(devId, label);
        if (devId === cleanDeviceId && myLicSlotIndex === -1) {
          myLicSlotIndex = idx;
        }
      }
    });

    claimSnaps.forEach((snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const devId = String(data.deviceId || '');
      const label = String(data.deviceLabel || 'Device');
      if (devId && !boundMap.has(devId)) {
        boundMap.set(devId, label);
      }
    });

    if (myLicSlotIndex !== -1) {
      tx.update(licSlotRefs[myLicSlotIndex], {
        deviceLabel: cleanLabel,
        lastSeenAt: serverTimestamp(),
      });
      boundMap.set(cleanDeviceId, cleanLabel);
      return {
        allowed: true,
        boundCount: boundMap.size,
        boundLabels: Array.from(boundMap.values()),
      };
    }

    if (boundMap.has(cleanDeviceId)) {
      if (firstEmptyLicSlotIndex !== -1) {
        tx.set(licSlotRefs[firstEmptyLicSlotIndex], {
          deviceId: cleanDeviceId,
          deviceLabel: cleanLabel,
          boundAtIso: new Date().toISOString(),
          lastSeenAt: serverTimestamp(),
        });
      }
      boundMap.set(cleanDeviceId, cleanLabel);
      return {
        allowed: true,
        boundCount: boundMap.size,
        boundLabels: Array.from(boundMap.values()),
      };
    }

    if (boundMap.size >= safeMax || firstEmptyLicSlotIndex === -1) {
      return {
        allowed: false,
        boundCount: boundMap.size,
        boundLabels: Array.from(boundMap.values()),
      };
    }

    tx.set(licSlotRefs[firstEmptyLicSlotIndex], {
      deviceId: cleanDeviceId,
      deviceLabel: cleanLabel,
      boundAtIso: new Date().toISOString(),
      lastSeenAt: serverTimestamp(),
    });
    boundMap.set(cleanDeviceId, cleanLabel);
    return {
      allowed: true,
      boundCount: boundMap.size,
      boundLabels: Array.from(boundMap.values()),
    };
  });
}

export async function bindClaimSlotCloud(
  keyId: string,
  maxDevices: number,
  deviceId: string,
  deviceLabel: string
): Promise<{
  allowed: boolean;
  boundCount: number;
  boundLabels: string[];
}> {
  const docId = sanitizeId(keyId);
  const safeMax = Math.max(1, Math.min(50, Math.round(maxDevices)));
  const cleanDeviceId = deviceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const cleanLabel = clampString(deviceLabel || 'Web Browser', 80);

  const claimSlotRefs = Array.from({ length: safeMax }, (_, i) =>
    doc(db, 'licenseClaims', docId, 'slots', String(i + 1))
  );

  return runTransaction(db, async (tx) => {
    const claimSnaps = await Promise.all(claimSlotRefs.map((ref) => tx.get(ref)));

    const boundMap = new Map<string, string>();
    let mySlotIndex = -1;
    let firstEmptySlotIndex = -1;

    claimSnaps.forEach((snap, idx) => {
      if (!snap.exists()) {
        if (firstEmptySlotIndex === -1) {
          firstEmptySlotIndex = idx;
        }
        return;
      }
      const data = snap.data();
      const devId = String(data.deviceId || '');
      const label = String(data.deviceLabel || 'Device');
      if (devId) {
        boundMap.set(devId, label);
        if (devId === cleanDeviceId && mySlotIndex === -1) {
          mySlotIndex = idx;
        }
      }
    });

    if (mySlotIndex !== -1) {
      tx.update(claimSlotRefs[mySlotIndex], {
        deviceLabel: cleanLabel,
        lastSeenAt: serverTimestamp(),
      });
      boundMap.set(cleanDeviceId, cleanLabel);
      return {
        allowed: true,
        boundCount: boundMap.size,
        boundLabels: Array.from(boundMap.values()),
      };
    }

    if (boundMap.size >= safeMax || firstEmptySlotIndex === -1) {
      return {
        allowed: false,
        boundCount: boundMap.size,
        boundLabels: Array.from(boundMap.values()),
      };
    }

    tx.set(claimSlotRefs[firstEmptySlotIndex], {
      deviceId: cleanDeviceId,
      deviceLabel: cleanLabel,
      boundAtIso: new Date().toISOString(),
      lastSeenAt: serverTimestamp(),
    });
    boundMap.set(cleanDeviceId, cleanLabel);
    return {
      allowed: true,
      boundCount: boundMap.size,
      boundLabels: Array.from(boundMap.values()),
    };
  });
}

export async function listLicenseSlotsCloud(
  keyId: string
): Promise<Array<{ deviceId: string; deviceLabel: string; boundAtIso: string }>> {
  const docId = sanitizeId(keyId);
  try {
    const [licSnap, claimSnap] = await Promise.all([
      getDocs(collection(db, 'licenses', docId, 'slots')),
      getDocs(collection(db, 'licenseClaims', docId, 'slots')),
    ]);
    const map = new Map<string, { deviceId: string; deviceLabel: string; boundAtIso: string }>();
    for (const d of [...claimSnap.docs, ...licSnap.docs]) {
      const data = d.data();
      const devId = String(data.deviceId || d.id);
      if (!devId) continue;
      map.set(devId, {
        deviceId: devId,
        deviceLabel: String(data.deviceLabel || 'Device'),
        boundAtIso: String(data.boundAtIso || ''),
      });
    }
    return Array.from(map.values());
  } catch {
    return [];
  }
}

export async function clearDeviceSlotsCloud(keyId: string): Promise<void> {
  const docId = sanitizeId(keyId);
  try {
    const [licSnap, claimSnap] = await Promise.all([
      getDocs(collection(db, 'licenses', docId, 'slots')),
      getDocs(collection(db, 'licenseClaims', docId, 'slots')),
    ]);
    const docs = [...licSnap.docs, ...claimSnap.docs];
    if (docs.length === 0) return;
    const batch = writeBatch(db);
    docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `licenses/${docId}/slots`);
  }
}

export async function submitEquipmentRequestCloud(input: {
  requestType: EquipmentRequestType;
  brandModel: string;
  messageText: string;
  customerName: string;
  licenseKeyId: string;
  planName: string;
  deviceId: string;
  deviceLabel: string;
  attachmentName: string;
  attachmentMime: '' | 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  attachmentDataUrl: string;
}): Promise<string> {
  const randHex = Array.from(window.crypto.getRandomValues(new Uint8Array(4)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  const requestId = sanitizeId(`REQ_${Date.now()}_${randHex}`);
  const path = `equipmentRequests/${requestId}`;

  const cleanDeviceId = input.deviceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'USD_DEV';
  const cleanMime = input.attachmentMime || '';
  const cleanDataUrl = cleanMime ? input.attachmentDataUrl.slice(0, 750000) : '';

  try {
    await setDoc(doc(db, 'equipmentRequests', requestId), {
      requestType: input.requestType,
      brandModel: clampString(input.brandModel || 'Brand Request', 120),
      messageText: clampString(input.messageText || '', 1200),
      customerName: clampString(input.customerName || '', 80),
      licenseKeyId: clampString(input.licenseKeyId || '', 64),
      planName: clampString(input.planName || '', 60),
      deviceId: cleanDeviceId,
      deviceLabel: clampString(input.deviceLabel || 'Web Browser', 80),
      attachmentName: cleanMime ? clampString(input.attachmentName || 'datasheet', 120) : '',
      attachmentMime: cleanMime,
      attachmentDataUrl: cleanDataUrl,
      status: 'pending',
      notifiedTelegram: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return requestId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeEquipmentRequests(
  isAdmin: boolean,
  onData: (requests: EquipmentRequest[]) => void
): () => void {
  if (!isAdmin) return () => {};
  const path = 'equipmentRequests';
  const q = query(collection(db, path), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list: EquipmentRequest[] = snap.docs.map((d) => {
        const data = d.data();
        const createdTs = data.createdAt as { toDate?: () => Date } | undefined;
        const createdAtIso =
          createdTs && typeof createdTs.toDate === 'function'
            ? createdTs.toDate().toISOString()
            : '';
        const mime =
          data.attachmentMime === 'image/jpeg' ||
          data.attachmentMime === 'image/png' ||
          data.attachmentMime === 'image/webp' ||
          data.attachmentMime === 'application/pdf'
            ? data.attachmentMime
            : '';
        return {
          id: d.id,
          requestType:
            data.requestType === 'inverter'
              ? 'inverter'
              : data.requestType === 'other'
                ? 'other'
                : 'solar_panel',
          brandModel: String(data.brandModel || ''),
          messageText: String(data.messageText || ''),
          customerName: String(data.customerName || ''),
          licenseKeyId: String(data.licenseKeyId || ''),
          planName: String(data.planName || ''),
          deviceId: String(data.deviceId || ''),
          deviceLabel: String(data.deviceLabel || ''),
          attachmentName: String(data.attachmentName || ''),
          attachmentMime: mime,
          attachmentDataUrl: typeof data.attachmentDataUrl === 'string' ? data.attachmentDataUrl : '',
          status: data.status === 'completed' ? 'completed' : 'pending',
          notifiedTelegram: Boolean(data.notifiedTelegram),
          createdAtIso,
        };
      });
      list.sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateEquipmentRequestStatusCloud(
  requestId: string,
  status: 'pending' | 'completed'
): Promise<void> {
  const docId = sanitizeId(requestId);
  const path = `equipmentRequests/${docId}`;
  try {
    await updateDoc(doc(db, 'equipmentRequests', docId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markEquipmentRequestNotifiedCloud(requestId: string): Promise<void> {
  const docId = sanitizeId(requestId);
  const path = `equipmentRequests/${docId}`;
  try {
    await updateDoc(doc(db, 'equipmentRequests', docId), {
      notifiedTelegram: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEquipmentRequestCloud(requestId: string): Promise<void> {
  const docId = sanitizeId(requestId);
  const path = `equipmentRequests/${docId}`;
  try {
    await deleteDoc(doc(db, 'equipmentRequests', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
