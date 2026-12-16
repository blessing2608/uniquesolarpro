import React, { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileText,
  ImagePlus,
  KeyRound,
  Laptop,
  Link as LinkIcon,
  LogIn,
  LogOut,
  PhoneCall,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  ShieldOff,
  Trash2,
  Users,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { auth } from '../firebase';
import {
  ADMIN_EMAIL,
  clearDeviceSlotsCloud,
  deleteEquipmentRequestCloud,
  listLicenseSlotsCloud,
  markEquipmentRequestNotifiedCloud,
  revokeLicenseRecordCloud,
  saveLicenseRecordCloud,
  saveSiteBrandingCloud,
  seedDefaultsToCloud,
  syncSiteBrandingMetaCloud,
  updateEquipmentRequestStatusCloud,
} from '../services/cloudSync';
import {
  createCloudLicensePayload,
  isStaticHostedFrontend,
  resolveApiUrl,
  syncServerLicenseMetadataToCloud,
} from '../services/licenseVerifier';
import {
  EquipmentRequest,
  Language,
  LicenseRecord,
  SiteBranding,
  ViberContact,
} from '../types/solar';
import { compressLogoFile } from '../utils/logoUpload';
import { buildViberChatUrl } from '../utils/viber';
import { LicenseCountdownTag } from './PlanCountdownBadge';

interface AdminControlPanelProps {
  lang: Language;
  user: User | null;
  isAdmin: boolean;
  branding: SiteBranding;
  cloudConnected: boolean;
  panelsCount: number;
  invertersCount: number;
  cloudLicenses: LicenseRecord[];
  equipmentRequests: EquipmentRequest[];
  adminAuthError?: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToast: (msg: string) => void;
}

interface BoundDeviceInfo {
  deviceId: string;
  deviceLabel: string;
  boundAtIso: string;
  lastSeenIso: string;
}

interface AuthorizedBotChatInfo {
  chatId: string;
  username?: string;
  displayName: string;
  addedAtIso: string;
  addedVia: string;
}

interface BotStatusResponse {
  telegramBotConfigured: boolean;
  telegramAdminConfigured: boolean;
  licenseSecretConfigured: boolean;
  webhookUrl: string;
  transportMode?: 'polling' | 'webhook' | 'broken_webhook' | 'unconfigured';
  activeWebhookUrl?: string;
  telegramLastError?: string;
  pendingUpdateCount?: number;
  customerAppUrl: string;
  configuredPublicAppUrl?: string;
  publicBackendUrl?: string;
  licensePublicKeyJwk?: string;
  botUsername?: string;
  botInviteToken?: string;
  botInviteLink?: string;
  openBotLinkGenMode?: boolean;
  authorizedBotChats?: AuthorizedBotChatInfo[];
  recentKeys: Array<{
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
    source: string;
    boundDevices: BoundDeviceInfo[];
  }>;
}

export const AdminControlPanel: React.FC<AdminControlPanelProps> = ({
  lang,
  user,
  isAdmin,
  branding,
  cloudConnected,
  panelsCount,
  invertersCount,
  cloudLicenses,
  equipmentRequests,
  adminAuthError,
  onSignIn,
  onSignOut,
  onToast,
}) => {
  const [brandName, setBrandName] = useState(branding.brandName);
  const [logoDataUrl, setLogoDataUrl] = useState(branding.logoDataUrl);
  const [requireLicense, setRequireLicense] = useState(branding.requireLicenseForUsers);
  const [botUsername, setBotUsername] = useState(branding.telegramBotUsername);
  const [viberContacts, setViberContacts] = useState<ViberContact[]>(branding.viberContacts || []);
  const [savingBrand, setSavingBrand] = useState(false);

  const [botStatus, setBotStatus] = useState<BotStatusResponse | null>(null);
  const [customerUrlInput, setCustomerUrlInput] = useState(branding.customerAppUrl || '');
  const [savingUrl, setSavingUrl] = useState(false);

  const [genDays, setGenDays] = useState(30);
  const [genDevices, setGenDevices] = useState(1);
  const [genNote, setGenNote] = useState('');
  const [generating, setGenerating] = useState(false);
  const [latestKey, setLatestKey] = useState<string | null>(null);
  const [latestProof, setLatestProof] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [cloudSlotsByKeyId, setCloudSlotsByKeyId] = useState<Record<string, BoundDeviceInfo[]>>({});

  const isStaticHostOnly =
    isStaticHostedFrontend() && !Boolean((import.meta.env.VITE_API_BASE_URL || '').trim());

  useEffect(() => {
    setBrandName(branding.brandName);
    setLogoDataUrl(branding.logoDataUrl);
    setRequireLicense(branding.requireLicenseForUsers);
    setBotUsername(branding.telegramBotUsername);
    setViberContacts(branding.viberContacts || []);
    if (branding.customerAppUrl && !branding.customerAppUrl.includes('.run.app')) {
      setCustomerUrlInput((prev) =>
        prev && !prev.includes('.run.app') ? prev : branding.customerAppUrl || ''
      );
    }
  }, [branding]);

  const loadCloudDeviceSlots = async (records: Array<{ keyId: string }>) => {
    if (!isAdmin || records.length === 0) return;
    try {
      const uniqueIds = Array.from(new Set(records.map((r) => r.keyId))).slice(0, 60);
      const entries = await Promise.all(
        uniqueIds.map(async (keyId) => {
          const slots = await listLicenseSlotsCloud(keyId);
          return [
            keyId,
            slots.map((s) => ({
              deviceId: s.deviceId,
              deviceLabel: s.deviceLabel,
              boundAtIso: s.boundAtIso,
              lastSeenIso: s.boundAtIso,
            })),
          ] as const;
        })
      );
      setCloudSlotsByKeyId(Object.fromEntries(entries));
    } catch {
      // Non-blocking slot read
    }
  };

  const loadBotStatus = async () => {
    if (!isAdmin || !auth.currentUser) return;
    if (isStaticHostOnly) {
      await loadCloudDeviceSlots(cloudLicenses);
      return;
    }
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch(resolveApiUrl('/api/admin/bot-status'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as BotStatusResponse;
        setBotStatus(data);
        const preferredUrl =
          (data.configuredPublicAppUrl && !data.configuredPublicAppUrl.includes('.run.app')
            ? data.configuredPublicAppUrl
            : '') ||
          (branding.customerAppUrl && !branding.customerAppUrl.includes('.run.app')
            ? branding.customerAppUrl
            : '') ||
          data.configuredPublicAppUrl ||
          '';
        if (preferredUrl) {
          setCustomerUrlInput((prev) =>
            prev && !prev.includes('.run.app') ? prev : preferredUrl
          );
        }
        void loadCloudDeviceSlots([...data.recentKeys, ...cloudLicenses]);
      } else {
        await loadCloudDeviceSlots(cloudLicenses);
      }
    } catch {
      await loadCloudDeviceSlots(cloudLicenses);
    }
  };

  // Auto-sync whenever botStatus or cloudLicenses updates
  useEffect(() => {
    if (!isAdmin || !auth.currentUser || !botStatus) return;
    const backendUrl =
      botStatus.publicBackendUrl ||
      (!isStaticHostedFrontend() && window.location.origin.startsWith('https://')
        ? window.location.origin
        : undefined);
    const serverConfigured = (botStatus.configuredPublicAppUrl || '').trim().replace(/\/+$/, '');
    const cloudSaved = (branding.customerAppUrl || '').trim().replace(/\/+$/, '');
    const customUrl =
      serverConfigured || (cloudSaved && !cloudSaved.includes('.run.app') ? cloudSaved : undefined);

    // If local server ledger was reset (e.g. container restart), restore GitHub Pages URL from Firestore to server
    if (!serverConfigured && cloudSaved && !cloudSaved.includes('.run.app') && !isStaticHostOnly) {
      void auth.currentUser
        .getIdToken()
        .then((token) =>
          fetch(resolveApiUrl('/api/admin/set-public-url'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ publicAppUrl: cloudSaved }),
          })
        )
        .catch(() => undefined);
    }

    void syncServerLicenseMetadataToCloud({
      uid: auth.currentUser.uid,
      recentKeys: botStatus.recentKeys,
      cloudLicenses,
      customerAppUrl: customUrl,
      backendApiUrl: backendUrl,
      licensePublicKeyJwk: botStatus.licensePublicKeyJwk,
    }).catch(() => {
      // Non-blocking auto-sync
    });
  }, [isAdmin, user?.uid, botStatus, cloudLicenses, branding.customerAppUrl]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadBotStatus();
    if (isStaticHostOnly) return;

    const timer = window.setInterval(() => void loadBotStatus(), 15_000);
    const onFocus = () => void loadBotStatus();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [isAdmin, user?.uid]);

  useEffect(() => {
    if (isAdmin && cloudLicenses.length > 0) {
      void loadCloudDeviceSlots([...(botStatus?.recentKeys || []), ...cloudLicenses]);
    }
  }, [isAdmin, cloudLicenses]);

  const handleManualCloudSync = async () => {
    if (!isAdmin || !auth.currentUser) return;
    setSyncingCloud(true);
    try {
      await loadBotStatus();
      if (!botStatus) {
        onToast(
          lang === 'my'
            ? 'Server မှ Telegram Key များကို AI Studio App ထဲမှ ဝင် Sync လုပ်ပေးပါ။'
            : 'Open Admin & Bot inside AI Studio to sync server Telegram keys to Cloud.'
        );
        return;
      }
      const res = await syncServerLicenseMetadataToCloud({
        uid: auth.currentUser.uid,
        recentKeys: botStatus.recentKeys,
        cloudLicenses,
        customerAppUrl: botStatus.configuredPublicAppUrl || undefined,
        licensePublicKeyJwk: botStatus.licensePublicKeyJwk,
        forceAllKeys: true,
      });
      onToast(
        lang === 'my'
          ? `Cloud Firestore သို့ Key (${res.syncedKeys} ခု) နှင့် Public Verification Key ကို Sync လုပ်ပြီးပါပြီ။`
          : `Synced ${res.syncedKeys} license key(s) and Public Key to Cloud Firestore.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressLogoFile(file);
      setLogoDataUrl(compressed);
      onToast(
        lang === 'my'
          ? 'Logo ပုံကို ပြင်ဆင်ပြီးပါပြီ။ Save Branding နှိပ်၍ Cloud သို့တင်ပါ။'
          : 'Logo ready. Click Save Branding to sync to all users.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Logo upload failed.');
    }
    e.target.value = '';
  };

  const handleAddViberContact = () => {
    if (viberContacts.length >= 50) return;
    setViberContacts((prev) => [...prev, { label: '', phone: '' }]);
  };

  const handleUpdateViberContact = (
    index: number,
    field: keyof ViberContact,
    value: string
  ) => {
    setViberContacts((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveViberContact = (index: number) => {
    setViberContacts((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    setSavingBrand(true);
    try {
      const cleanedViber = viberContacts
        .map((c) => ({
          label: c.label.trim().slice(0, 40),
          phone: c.phone.trim().slice(0, 32),
        }))
        .filter((c) => c.phone.length >= 3);

      await saveSiteBrandingCloud(
        {
          brandName: brandName.trim() || 'Unique Solar Design',
          logoDataUrl,
          requireLicenseForUsers: requireLicense,
          telegramBotUsername: botUsername.trim(),
          viberContacts: cleanedViber,
          customerAppUrl: customerUrlInput.trim() || branding.customerAppUrl || '',
          licensePublicKeyJwk:
            botStatus?.licensePublicKeyJwk || branding.licensePublicKeyJwk || '',
        },
        auth.currentUser.uid
      );
      setViberContacts(cleanedViber);
      onToast(
        lang === 'my'
          ? 'Logo, Viber နံပါတ်များ နှင့် Paid Gate ဆက်တင်ကို Cloud သို့ Sync လုပ်ပြီးပါပြီ။'
          : 'Branding, Viber contacts, and Paid Gate synced to all users.'
      );
    } finally {
      setSavingBrand(false);
    }
  };

  const handleSaveCustomerUrl = async () => {
    if (!auth.currentUser) return;
    const cleanTarget = customerUrlInput.trim().replace(/\/+$/, '');
    if (!cleanTarget) return;
    setSavingUrl(true);
    try {
      let savedUrl = cleanTarget;
      if (!isStaticHostOnly) {
        try {
          const token = await auth.currentUser.getIdToken();
          const res = await fetch(resolveApiUrl('/api/admin/set-public-url'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ publicAppUrl: cleanTarget }),
          });
          if (res.ok) {
            const data = await res.json();
            savedUrl = data.publicAppUrl || cleanTarget;
          }
        } catch {
          // Fall back to direct Firestore update
        }
      }

      await syncSiteBrandingMetaCloud(
        {
          customerAppUrl: savedUrl,
          licensePublicKeyJwk:
            botStatus?.licensePublicKeyJwk || branding.licensePublicKeyJwk || undefined,
        },
        auth.currentUser.uid
      );
      await loadBotStatus();
      onToast(
        lang === 'my'
          ? 'GitHub / Customer Link ကို သိမ်းဆည်းပြီးပါပြီ။'
          : 'Saved GitHub / Customer link.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save customer URL.');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleSeedCloud = async () => {
    if (!auth.currentUser) return;
    setSeeding(true);
    try {
      await seedDefaultsToCloud(auth.currentUser.uid);
      onToast(
        lang === 'my'
          ? 'Sample Solar & Inverter Database ကို Cloud Firestore သို့ တင်ပြီးပါပြီ။'
          : 'Seeded default panels and inverters to Cloud Firestore.'
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleGenerateKey = async (days: number, devices: number, noteText: string) => {
    if (!auth.currentUser) return;
    setGenerating(true);
    try {
      if (!isStaticHostOnly) {
        try {
          const token = await auth.currentUser.getIdToken();
          const res = await fetch(resolveApiUrl('/api/admin/generate-key'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              durationDays: days,
              maxDevices: devices,
              note: noteText,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            setLatestKey(data.keyCode);
            setLatestProof(data.proof || null);
            setGenNote('');
            await saveLicenseRecordCloud(
              {
                keyId: data.keyId,
                keyHash: data.keyHash,
                planName: data.planName,
                durationDays: data.durationDays,
                maxDevices: data.maxDevices,
                expiresAtIso: data.expiresAtIso,
                status: 'active',
                note: noteText,
              },
              auth.currentUser.uid
            );
            await loadBotStatus();
            onToast(
              lang === 'my'
                ? `License Key (${devices} Device) ထုတ်ပေးပြီး Cloud သို့ Sync လုပ်ပြီးပါပြီ။`
                : `Generated license key (${devices} device limit) and synced to Cloud.`
            );
            return;
          }
        } catch {
          // Fall through to direct browser Firestore generation
        }
      }

      // Direct Cloud Firestore generation (works on GitHub Pages without AI Studio server)
      const generated = await createCloudLicensePayload(days, devices, noteText);
      await saveLicenseRecordCloud(
        {
          keyId: generated.keyId,
          keyHash: generated.keyHash,
          planName: generated.planName,
          durationDays: generated.durationDays,
          maxDevices: generated.maxDevices,
          expiresAtIso: generated.expiresAtIso,
          status: 'active',
          note: generated.note,
        },
        auth.currentUser.uid
      );
      setLatestKey(generated.keyCode);
      setLatestProof(null);
      setGenNote('');
      await loadCloudDeviceSlots(cloudLicenses);
      onToast(
        lang === 'my'
          ? `Cloud License Key (${devices} Device) ကို GitHub Page မှ တိုက်ရိုက်ထုတ်ပြီးပါပြီ။`
          : `Generated & saved Cloud License Key (${devices} device limit).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to generate key.');
    } finally {
      setGenerating(false);
    }
  };

  const handleResetDevices = async (keyId: string) => {
    if (!auth.currentUser) return;
    if (!isStaticHostOnly) {
      try {
        const token = await auth.currentUser.getIdToken();
        await fetch(resolveApiUrl('/api/admin/reset-devices'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ keyId }),
        });
      } catch {
        // Continue clearing Firestore slots
      }
    }
    try {
      await clearDeviceSlotsCloud(keyId);
    } catch {
      // Ignore if no cloud slots exist
    }
    setCloudSlotsByKeyId((prev) => ({ ...prev, [keyId]: [] }));
    await loadBotStatus();
    onToast(
      lang === 'my'
        ? `Key ${keyId} အတွက် Device Lock ကို Reset လုပ်ပြီးပါပြီ။`
        : `Cleared bound devices for ${keyId}.`
    );
  };

  const handleRevoke = async (keyId: string) => {
    if (!auth.currentUser) return;
    if (!isStaticHostOnly) {
      try {
        const token = await auth.currentUser.getIdToken();
        await fetch(resolveApiUrl('/api/admin/revoke-key'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ keyId }),
        });
      } catch {
        // Continue revoking in Firestore
      }
    }
    try {
      await revokeLicenseRecordCloud(keyId);
    } catch {
      // Key might be Telegram-generated without Firestore ledger doc
    }
    await loadBotStatus();
    onToast(`Revoked license ${keyId}`);
  };

  const handleRegisterWebhook = async () => {
    if (!auth.currentUser) return;
    const token = await auth.currentUser.getIdToken();
    const res = await fetch(resolveApiUrl('/api/admin/telegram/register-webhook'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    await loadBotStatus();
    if (res.ok) {
      onToast(`Webhook registered: ${data.webhookUrl}`);
    } else {
      onToast(data.error || 'Webhook registration failed.');
    }
  };

  const handleEnablePolling = async () => {
    if (!auth.currentUser) return;
    const token = await auth.currentUser.getIdToken();
    const res = await fetch(resolveApiUrl('/api/admin/telegram/enable-polling'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    await loadBotStatus();
    if (res.ok) {
      onToast(
        lang === 'my'
          ? 'Telegram Bot Live Polling Mode ပြန်ဖွင့်ပြီးပါပြီ။'
          : 'Telegram Bot switched to Live Polling mode.'
      );
    } else {
      onToast(data.error || 'Failed to enable polling mode.');
    }
  };

  const copyText = async (text: string, id: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleUpdateBotAccess = async (patch: {
    openBotLinkGenMode?: boolean;
    rotateInvite?: boolean;
    removeChatId?: string;
  }) => {
    if (!auth.currentUser || isStaticHostOnly) return;
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch(resolveApiUrl('/api/admin/bot-access'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        await loadBotStatus();
        if (patch.rotateInvite) {
          onToast(
            lang === 'my'
              ? 'Bot Generator Link အသစ် ပြောင်းလဲပြီးပါပြီ။'
              : 'Rotated multi-account Bot Generator Link.'
          );
        } else if (typeof patch.openBotLinkGenMode === 'boolean') {
          onToast(
            patch.openBotLinkGenMode
              ? lang === 'my'
                ? 'Open Bot Mode ဖွင့်လိုက်ပါပြီ (မည်သည့် Telegram acc မဆို /gen နိုင်ပါပြီ)။'
                : 'Open Bot Mode enabled (any Telegram account can generate keys).'
              : lang === 'my'
                ? 'Invite-Link Mode သို့ ပြန်ပြောင်းလိုက်ပါပြီ။'
                : 'Switched back to Bot Invite-Link access mode.'
          );
        } else if (patch.removeChatId) {
          onToast(lang === 'my' ? 'Telegram account ကို ဖယ်ရှားပြီးပါပြီ။' : 'Removed Telegram account.');
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update bot access.');
    }
  };

  const handleToggleRequestStatus = async (req: EquipmentRequest) => {
    const nextStatus = req.status === 'pending' ? 'completed' : 'pending';
    await updateEquipmentRequestStatusCloud(req.id, nextStatus);
    onToast(
      nextStatus === 'completed'
        ? lang === 'my'
          ? 'ထည့်သွင်းပြီးအဖြစ် မှတ်သားပြီးပါပြီ။'
          : 'Marked request as completed.'
        : lang === 'my'
          ? 'Pending သို့ ပြန်ပြောင်းပြီးပါပြီ။'
          : 'Reopened request.'
    );
  };

  const handleResendRequestTelegram = async (req: EquipmentRequest) => {
    if (!auth.currentUser || isStaticHostOnly) return;
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch(resolveApiUrl('/api/admin/requests/notify-telegram'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestId: `manual_${req.id}_${Date.now()}`,
          requestType: req.requestType,
          brandModel: req.brandModel,
          messageText: req.messageText,
          customerName: req.customerName,
          licenseKeyId: req.licenseKeyId,
          planName: req.planName,
          deviceLabel: req.deviceLabel,
          attachmentName: req.attachmentName,
          attachmentMime: req.attachmentMime,
          attachmentDataUrl: req.attachmentDataUrl,
        }),
      });
      if (res.ok) {
        if (!req.notifiedTelegram) {
          await markEquipmentRequestNotifiedCloud(req.id);
        }
        onToast(
          lang === 'my'
            ? 'Telegram Bot ထံသို့ Notification ထပ်မံပေးပို့ပြီးပါပြီ။'
            : 'Sent notification to Telegram Bot.'
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send Telegram alert.');
    }
  };

  const handleDownloadRequestAttachment = (req: EquipmentRequest) => {
    const match = req.attachmentDataUrl.match(
      /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/
    );
    if (!match) return;
    const mime = match[1];
    const binary = window.atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = req.attachmentName || (mime === 'application/pdf' ? 'datasheet.pdf' : 'datasheet.jpg');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  if (!user) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl mx-auto text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
          <Shield className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">
          {lang === 'my' ? 'Admin Cloud & License စီမံခန့်ခွဲမှု' : 'Administrator Cloud Console'}
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          {lang === 'my'
            ? `Solar Database CSV တင်ရန်၊ Website Logo ပြောင်းရန် နှင့် Telegram License Key Bot စီမံရန် Admin Google Account (${ADMIN_EMAIL}) ဖြင့် ဝင်ရောက်ပါ။`
            : `Sign in with the administrator Google account (${ADMIN_EMAIL}) to publish CSV updates to all users, upload a custom logo, and manage Telegram license keys.`}
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800"
        >
          <LogIn className="w-4 h-4" />
          {lang === 'my' ? 'Admin Google ဖြင့် ဝင်မည်' : 'Sign In with Google'}
        </button>

        {adminAuthError === 'unauthorized-domain' && (
          <div className="text-left p-4 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2">
            <div className="font-bold">
              {lang === 'my'
                ? 'GitHub Page / Domain အသစ်မှ Admin Login ဝင်ရန် ၁ ကြိမ် ခွင့်ပြုချက်ထည့်ပေးရပါမည်'
                : 'One-Time Setup Required to Sign In as Admin from This Domain'}
            </div>
            <p className="text-amber-900 leading-relaxed">
              {lang === 'my'
                ? 'လက်ရှိ Domain ကို Firebase Authentication တွင် ခွင့်ပြုစာရင်း (Authorized domains) မထည့်ရသေး၍ Google Login ပိတ်ထားခြင်းဖြစ်ပါသည် (သာမန် License Customer များ Admin ထဲ ဝင်ခွင့်မရှိပါ)။ Admin ကိုယ်တိုင် ဤ Link မှ ဝင်လိုပါက အောက်ပါအတိုင်း ၁ ကြိမ်သာ ထည့်ပေးပါ:'
                : 'Regular license users cannot access Admin & Bot. If you are the Admin trying to sign in from this domain, add this hostname once in Firebase Console:'}
            </p>
            <div className="flex flex-wrap items-center gap-2 bg-white border border-amber-200 rounded p-2">
              <code className="font-mono text-xs text-slate-900 flex-1 break-all">
                {window.location.hostname}
              </code>
              <button
                type="button"
                onClick={() => copyText(window.location.hostname, 'auth-domain')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded hover:bg-slate-800"
              >
                {copiedId === 'auth-domain' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {lang === 'my' ? 'Domain ကူးရန်' : 'Copy Domain'}
              </button>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900">
              <li>
                {lang === 'my'
                  ? 'Firebase Console -> Authentication -> Settings -> Authorized domains သို့သွားပါ။'
                  : 'Open Firebase Console -> Authentication -> Settings -> Authorized domains.'}
              </li>
              <li>
                {lang === 'my'
                  ? `"Add domain" နှိပ်ပြီး ${window.location.hostname} ကို ထည့်သိမ်းပါ။`
                  : `Click "Add domain" and save ${window.location.hostname}.`}
              </li>
              <li>
                {lang === 'my'
                  ? 'ပြီးလျှင် ဤ Page ကို Refresh လုပ်ပြီး Admin Google ဖြင့် ဝင်နိုင်ပါပြီ။'
                  : 'Refresh this page and click Sign In with Google again.'}
              </li>
            </ol>
            <a
              href="https://console.firebase.google.com/project/intense-nova-1mbw7/authentication/settings"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {lang === 'my' ? 'Firebase Authorized Domains ဖွင့်ရန်' : 'Open Firebase Authorized Domains'}
            </a>
          </div>
        )}

        {adminAuthError && adminAuthError !== 'unauthorized-domain' && (
          <div className="text-left p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {adminAuthError}
          </div>
        )}
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl mx-auto text-center space-y-4">
        <h2 className="text-lg font-bold text-slate-900">
          {lang === 'my' ? 'Admin အကောင့် မဟုတ်ပါ' : 'Signed In as Standard User'}
        </h2>
        <p className="text-sm text-slate-600">
          Signed in as <strong className="font-mono">{user.email}</strong>. Only{' '}
          <strong className="font-mono">{ADMIN_EMAIL}</strong> can edit the shared cloud
          database, branding logo, and licenses.
        </p>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    );
  }

  // Merge server recentKeys (which include boundDevices + keyCode) with Firestore ledger
  const serverKeysById = new Map(
    (botStatus?.recentKeys || []).map((k) => [k.keyId, k])
  );
  const mergedKeys = (() => {
    const seen = new Set<string>();
    const combined: Array<{
      keyId: string;
      keyCode?: string;
      planName: string;
      maxDevices: number;
      expiresAtIso: string;
      status: 'active' | 'revoked';
      note: string;
      boundDevices: BoundDeviceInfo[];
    }> = [];

    const mergeDevices = (
      serverList: BoundDeviceInfo[],
      cloudList: BoundDeviceInfo[]
    ): BoundDeviceInfo[] => {
      const map = new Map<string, BoundDeviceInfo>();
      for (const d of cloudList) {
        map.set(d.deviceId, d);
      }
      for (const d of serverList) {
        map.set(d.deviceId, d);
      }
      return Array.from(map.values());
    };

    for (const sk of botStatus?.recentKeys || []) {
      seen.add(sk.keyId);
      const cloudSlots = cloudSlotsByKeyId[sk.keyId] || [];
      combined.push({
        ...sk,
        boundDevices: mergeDevices(sk.boundDevices, cloudSlots),
      });
    }
    for (const fl of cloudLicenses) {
      if (!seen.has(fl.keyId)) {
        const srv = serverKeysById.get(fl.keyId);
        const cloudSlots = cloudSlotsByKeyId[fl.keyId] || [];
        combined.push({
          keyId: fl.keyId,
          keyCode: srv?.keyCode,
          planName: fl.planName,
          maxDevices: fl.maxDevices || srv?.maxDevices || 1,
          expiresAtIso: fl.expiresAtIso,
          status: fl.status,
          note: fl.note,
          boundDevices: mergeDevices(srv?.boundDevices || [], cloudSlots),
        });
      }
    }
    return combined;
  })();

  const publicKeySynced = Boolean(branding.licensePublicKeyJwk);
  const cloudKeyIdSet = new Set(cloudLicenses.filter((c) => Boolean(c.keyHash)).map((c) => c.keyId));
  const serverKeysCount = botStatus?.recentKeys?.length || 0;
  const serverKeysSyncedCount = (botStatus?.recentKeys || []).filter((k) =>
    cloudKeyIdSet.has(k.keyId)
  ).length;

  const activeCustomerUrl = (
    botStatus?.configuredPublicAppUrl ||
    (branding.customerAppUrl && !branding.customerAppUrl.includes('.run.app')
      ? branding.customerAppUrl
      : '') ||
    customerUrlInput ||
    botStatus?.customerAppUrl ||
    window.location.origin
  ).replace(/\/+$/, '');

  return (
    <div className="space-y-6">
      {/* Admin Header & Firebase Cloud Status */}
      <section className="bg-slate-950 text-white rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-amber-400">
            Firebase Spark Free Cloud · Real-Time Sync Active
          </p>
          <h1 className="text-xl font-bold tracking-tight">
            Admin Cloud Control, Logo & Telegram License Bot
          </h1>
          <p className="text-xs text-slate-300">
            Admin: <span className="font-mono">{user.email}</span> · Cloud Status:{' '}
            <span>{cloudConnected ? 'Connected' : 'Connecting'}</span> · Synced:{' '}
            <span className="font-mono">{panelsCount}</span> panels /{' '}
            <span className="font-mono">{invertersCount}</span> inverters
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleSeedCloud}
            disabled={seeding}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <CloudUpload className="w-4 h-4" />
            {seeding
              ? 'Uploading...'
              : lang === 'my'
                ? 'Default Catalog ကို Cloud တင်မည်'
                : 'Push Default Catalog to Cloud'}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-700 text-slate-200 rounded-md hover:bg-slate-900 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </section>

      {/* GitHub Pages & Customer Access Link Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <LinkIcon className="w-4 h-4 text-amber-600 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900">
              {lang === 'my'
                ? 'GitHub Pages Link ချိတ်ဆက်ရန် (VPN မလိုဘဲ Telegram Bot မှ ထုတ်ပေးမည့် Link)'
                : 'GitHub Pages & Customer Link (Auto-included in Telegram Bot Key Messages)'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyText(activeCustomerUrl, 'customer-url')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copiedId === 'customer-url' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {lang === 'my' ? 'Link ကူးယူရန်' : 'Copy Customer Link'}
            </button>
            <a
              href={activeCustomerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open
            </a>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={customerUrlInput}
            onChange={(e) => setCustomerUrlInput(e.target.value)}
            placeholder="https://blessing2608.github.io/uniquesolarpro"
            className="flex-1 h-9 px-3 text-xs font-mono border border-slate-300 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:border-amber-600"
          />
          <button
            type="button"
            disabled={savingUrl}
            onClick={handleSaveCustomerUrl}
            className="px-4 h-9 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {savingUrl
              ? 'Saving...'
              : lang === 'my'
                ? 'Telegram Bot Link သိမ်းမည်'
                : 'Save Link for Bot'}
          </button>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
          <div className="font-semibold text-slate-900">
            {lang === 'my'
              ? 'VPN မလိုဘဲ GitHub Link ဖြင့် ချိတ်ဆက်နည်း (၃ ဆင့်):'
              : 'Connect GitHub Pages (VPN-Free Customer Access in 3 Steps):'}
          </div>
          <ol className="list-decimal list-inside space-y-1 text-[11px] sm:text-xs text-slate-600">
            <li>
              {lang === 'my'
                ? 'AI Studio ညာဘက်အပေါ်ရှိ GitHub Icon မှတစ်ဆင့် GitHub Repository ထဲသို့ Push လုပ်ပါ (GitHub Pages Workflow ဖိုင်ကို အလိုအလျောက် ထည့်ပေးပြီးသားဖြစ်ပါသည်)။'
                : 'Push this project to GitHub using the AI Studio GitHub button (automated GitHub Pages workflow is already included).'}
            </li>
            <li>
              {lang === 'my'
                ? 'GitHub Repo -> Settings -> Pages -> Source တွင် "GitHub Actions" ကိုရွေးပါ။ ပြီးလျှင် ရလာသော https://username.github.io/repo-name Link ကို အပေါ်တွင်ထည့်ပြီး Save နှိပ်ပါ (သို့မဟုတ် Telegram Bot တွင် /seturl https://... ပို့ပါ)။'
                : 'In GitHub Repo -> Settings -> Pages -> Source, choose "GitHub Actions". Paste your https://username.github.io/repo-name URL above and Save (or send /seturl in Telegram).'}
            </li>
            <li>
              {lang === 'my'
                ? 'Telegram Bot မှ /gen30 ထုတ်တိုင်း GitHub Link + 1-Click Activation Link တန်းပို့ပေးပါမည်။ Customer များ VPN ခံစရာမလိုဘဲ တန်းဝင်သုံးနိုင်ပါပြီ။'
                : 'Every key generated by the Telegram Bot will automatically send your GitHub link + signed 1-Click activation link so customers open without VPN.'}
            </li>
          </ol>
        </div>
      </section>

      {/* Customer Requests Notification Inbox */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="relative">
              <Bell className="w-5 h-5 text-amber-600" />
              {equipmentRequests.some((r) => r.status === 'pending') && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-600 ring-2 ring-white" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {lang === 'my'
                  ? `Customer Brand / PDF / ဓာတ်ပုံ တောင်းဆိုချက်များ (${equipmentRequests.filter((r) => r.status === 'pending').length} ခုအသစ်)`
                  : `Customer Brand & Datasheet Requests (${equipmentRequests.filter((r) => r.status === 'pending').length} Pending)`}
              </h2>
              <p className="text-xs text-slate-500">
                {lang === 'my'
                  ? 'License ဝယ်ထားသူများမှ ပို့လာသော PDF၊ ဓာတ်ပုံ နှင့် Brand စာရင်းများကို ကြည့်ရှုပြီး Cloud Catalog ထဲ ထည့်သွင်းပေးနိုင်ပါသည်။'
                  : 'Review PDFs, nameplate photos, and typed requests submitted by licensed customers.'}
              </p>
            </div>
          </div>
        </div>

        {equipmentRequests.length === 0 ? (
          <div className="p-4 rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 text-center">
            {lang === 'my'
              ? 'Customer များမှ Brand / Datasheet တောင်းဆိုချက် မရှိသေးပါ။'
              : 'No customer equipment requests yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-[420px] overflow-y-auto">
            {equipmentRequests.map((req) => (
              <div
                key={req.id}
                className={`p-4 flex flex-col md:flex-row md:items-start justify-between gap-4 text-xs ${
                  req.status === 'pending' ? 'bg-amber-50/40' : 'bg-white opacity-80'
                }`}
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                        req.status === 'pending'
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {req.status === 'pending'
                        ? lang === 'my'
                          ? 'အသစ် (Pending)'
                          : 'PENDING'
                        : lang === 'my'
                          ? 'ပြီးစီး (Done)'
                          : 'DONE'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                      {req.requestType === 'inverter'
                        ? 'Inverter'
                        : req.requestType === 'other'
                          ? 'Both / Other'
                          : 'Solar Panel'}
                    </span>
                    <span className="font-bold text-slate-900 text-sm">{req.brandModel}</span>
                    {req.createdAtIso && (
                      <span className="text-slate-400 font-mono text-[11px]">
                        {req.createdAtIso.slice(0, 16).replace('T', ' ')}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    {req.customerName && (
                      <span>
                        Customer: <strong className="text-slate-800">{req.customerName}</strong>
                      </span>
                    )}
                    {req.licenseKeyId && (
                      <span>
                        Key: <code className="font-mono text-slate-800">{req.licenseKeyId}</code>
                        {req.planName ? ` (${req.planName})` : ''}
                      </span>
                    )}
                    <span>Device: {req.deviceLabel}</span>
                    <span
                      className={
                        req.notifiedTelegram ? 'text-emerald-700 font-medium' : 'text-amber-700'
                      }
                    >
                      {req.notifiedTelegram ? 'Telegram Notified' : 'Cloud Saved'}
                    </span>
                  </div>

                  {req.messageText && (
                    <p className="text-slate-800 bg-white border border-slate-200 rounded-md p-2.5 whitespace-pre-wrap">
                      {req.messageText}
                    </p>
                  )}

                  {req.attachmentDataUrl && req.attachmentMime && (
                    <div className="pt-1 flex flex-wrap items-center gap-3">
                      {req.attachmentMime === 'application/pdf' ? (
                        <button
                          type="button"
                          onClick={() => handleDownloadRequestAttachment(req)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-200 bg-red-50 text-red-900 font-medium hover:bg-red-100"
                        >
                          <FileText className="w-3.5 h-3.5 text-red-600" />
                          <span>{req.attachmentName || 'datasheet.pdf'}</span>
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      ) : /^data:image\/(jpeg|png|webp);base64,/.test(req.attachmentDataUrl) ? (
                        <div className="flex items-center gap-2.5">
                          <img
                            src={req.attachmentDataUrl}
                            alt={req.attachmentName || req.brandModel}
                            className="h-20 w-28 object-cover rounded border border-slate-200 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleDownloadRequestAttachment(req)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {req.attachmentName || 'Download Photo'}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className="flex md:flex-col items-center md:items-end gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleRequestStatus(req)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border font-medium whitespace-nowrap ${
                      req.status === 'pending'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {req.status === 'pending'
                      ? lang === 'my'
                        ? 'ထည့်ပြီး (Done)'
                        : 'Mark Done'
                      : lang === 'my'
                        ? 'Reopen'
                        : 'Reopen'}
                  </button>
                  {!isStaticHostOnly && (
                    <button
                      type="button"
                      onClick={() => handleResendRequestTelegram(req)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 whitespace-nowrap"
                    >
                      <Send className="w-3 h-3" />
                      {lang === 'my' ? 'Bot ထံပို့' : 'Send to Bot'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteEquipmentRequestCloud(req.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-200 bg-white text-red-700 hover:bg-red-50 whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    {lang === 'my' ? 'ဖျက်မည်' : 'Delete'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Logo Upload, Branding & Paid License Gate */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {lang === 'my'
                ? 'Logo Upload နှင့် Paid Gate ဆက်တင်'
                : 'Logo Upload & Paid Access Settings'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'my'
                ? 'Admin မှ တင်လိုက်သော Logo နှင့် ဆက်တင်များသည် User အားလုံးထံ ချက်ချင်းပြောင်းလဲသွားပါမည်။'
                : 'Uploaded logo and licensing controls sync immediately to every user.'}
            </p>
          </div>

          <form onSubmit={handleSaveBranding} className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                {logoDataUrl ? (
                  <img
                    src={logoDataUrl}
                    alt="Uploaded Brand Logo"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400 text-center px-1">
                    Default Solar Icon
                  </span>
                )}
              </div>
              <div className="space-y-2 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {lang === 'my' ? 'Logo ပုံတင်ရန်' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl('')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-700 border border-red-200 rounded-md hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  PNG, JPG, WebP, or SVG (auto-compressed for instant cloud sync)
                </p>
              </div>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-slate-700">Brand / Website Name</span>
              <input
                type="text"
                maxLength={80}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full h-9 px-3 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
              />
            </label>

            {/* Multiple Viber Contact Numbers */}
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <PhoneCall className="w-3.5 h-3.5 text-[#7360f2]" />
                  <span>
                    {lang === 'my'
                      ? 'Viber ဆက်သွယ်ရန် နံပါတ်များ (နှစ်ခု/သုံးခု ကြိုက်သလောက်ထည့်နိုင်)'
                      : 'Viber Contact Numbers (Add Multiple)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAddViberContact}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#7360f2] text-white rounded hover:bg-[#5f4ce0] shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  {lang === 'my' ? 'နံပါတ်ထပ်ထည့်' : 'Add Viber'}
                </button>
              </div>

              {viberContacts.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  {lang === 'my'
                    ? 'Viber နံပါတ် မထည့်ရသေးပါ။ "+ နံပါတ်ထပ်ထည့်" ကိုနှိပ်ပြီး Customer များ နှိပ်တာနဲ့ တန်းရောက်မည့် Viber ဖုန်းနံပါတ်များ ထည့်နိုင်ပါသည်။'
                    : 'No Viber numbers added yet. Click "+ Add Viber" to display direct Viber chat buttons on the user gate.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {viberContacts.map((item, idx) => (
                    <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={40}
                        placeholder={lang === 'my' ? 'အမည် (ဥပမာ Sales 1)' : 'Label (e.g. Sales 1)'}
                        value={item.label}
                        onChange={(e) => handleUpdateViberContact(idx, 'label', e.target.value)}
                        className="w-full sm:w-32 h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#7360f2]"
                      />
                      <input
                        type="text"
                        maxLength={32}
                        placeholder="0979... / +95979..."
                        value={item.phone}
                        onChange={(e) => handleUpdateViberContact(idx, 'phone', e.target.value)}
                        className="flex-1 min-w-[140px] h-8 px-2.5 text-xs font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:border-[#7360f2]"
                      />
                      {item.phone.trim().length >= 3 && (
                        <a
                          href={buildViberChatUrl(item.phone)}
                          title="Test Viber Link"
                          className="h-8 px-2 inline-flex items-center justify-center border border-slate-300 rounded-md bg-white text-[#7360f2] hover:bg-slate-100 shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveViberContact(idx)}
                        title="Remove"
                        className="h-8 px-2 inline-flex items-center justify-center border border-red-200 rounded-md bg-white text-red-600 hover:bg-red-50 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <p className="text-[11px] text-slate-500">
                    {lang === 'my'
                      ? '09... ဖြင့်ထည့်လျှင်လည်း Viber ဖွင့်သည့်အခါ +959... အဖြစ် အလိုအလျောက် ပြောင်းဖွင့်ပေးပါမည်။'
                      : 'Local 09... numbers automatically convert to +959... for direct Viber app launch.'}
                  </p>
                </div>
              )}
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-slate-700">
                Telegram Bot Username (optional, shown on paid gate)
              </span>
              <input
                type="text"
                maxLength={64}
                placeholder="@UniqueSolarLicenseBot"
                value={botUsername}
                onChange={(e) => setBotUsername(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
              />
            </label>

            <label
              className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer ${
                requireLicense
                  ? 'border-emerald-300 bg-emerald-50/60'
                  : 'border-amber-300 bg-amber-50/70'
              }`}
            >
              <input
                type="checkbox"
                checked={requireLicense}
                onChange={(e) => setRequireLicense(e.target.checked)}
                className="mt-0.5"
              />
              <div className="text-xs">
                <div className="font-semibold text-slate-900">
                  {lang === 'my'
                    ? 'Paid User ဖြစ်မှသာ ဝင်သုံးခွင့်ပြုမည် (Paid License Gate)'
                    : 'Require Paid License Key for Users'}
                </div>
                <div className="text-slate-600 mt-0.5">
                  {lang === 'my'
                    ? 'ဖွင့်ထားပါက Paid License Key ထည့်ပြီးမှသာ System ထဲ ဝင်သုံးနိုင်မည်ဖြစ်ပြီး ရှေ့ဆုံးစာမျက်နှာတွင် Viber နံပါတ်များ ပေါ်နေပါမည်။'
                    : 'Enforces valid license expiration and per-key device limits for all non-admin visitors, showing Viber contacts on the front gate.'}
                </div>
              </div>
            </label>

            <button
              type="submit"
              disabled={savingBrand}
              className="w-full h-10 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-50 transition-colors"
            >
              {savingBrand
                ? 'Saving to Cloud...'
                : lang === 'my'
                  ? 'Branding, Viber နှင့် Paid Gate ကို Cloud သို့ သိမ်းဆည်းမည်'
                  : 'Save Branding, Viber & Paid Gate to Cloud'}
            </button>
          </form>
        </section>

        {/* Right: Telegram Bot Status & License Generator with Device Limit */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Bot className="w-5 h-5 text-sky-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {lang === 'my'
                    ? 'Telegram License Bot, သက်တမ်း နှင့် Device ကန့်သတ်ချက်'
                    : 'Telegram Auto-License Bot & Device Limits'}
                </h2>
                <p className="text-xs text-slate-500">
                  {lang === 'my'
                    ? 'Telegram တွင် /gen30, /gen 30 2 CustomerName ဟုပို့၍ သက်တမ်း + Device Limit ပါသော Key နှင့် Link ထုတ်နိုင်ပါသည်။'
                    : 'Use /gen30 or /gen <days> <devices> [note] in Telegram or generate keys directly below.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadBotStatus}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
              <div className="text-slate-500">TELEGRAM_BOT_TOKEN</div>
              <div
                className={`font-semibold mt-1 ${
                  botStatus?.telegramBotConfigured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {botStatus?.telegramBotConfigured ? 'Configured' : 'Set in AI Studio Secrets'}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
              <div className="text-slate-500">TELEGRAM_ADMIN_CHAT_ID</div>
              <div
                className={`font-semibold mt-1 ${
                  botStatus?.telegramAdminConfigured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {botStatus?.telegramAdminConfigured ? 'Authorized' : 'Set in AI Studio Secrets'}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
              <div className="text-slate-500">LICENSE_SECRET</div>
              <div
                className={`font-semibold mt-1 ${
                  botStatus?.licenseSecretConfigured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {botStatus?.licenseSecretConfigured ? 'Persistent Secret Set' : 'Set in Secrets'}
              </div>
            </div>
          </div>

          {botStatus?.telegramBotConfigured && (
            <div className="space-y-3">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border text-xs ${
                  botStatus.transportMode === 'broken_webhook'
                    ? 'bg-red-50 border-red-200'
                    : botStatus.transportMode === 'polling'
                      ? 'bg-emerald-50 border-emerald-200'
                      : 'bg-sky-50 border-sky-200'
                }`}
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="font-semibold text-slate-900">
                    {botStatus.transportMode === 'broken_webhook'
                      ? lang === 'my'
                        ? 'Webhook ပိတ်နေပါသည် — Live Polling ပြန်ဖွင့်ရန် လိုအပ်ပါသည်'
                        : 'Broken Preview Webhook Detected — Switch to Live Polling'
                      : botStatus.transportMode === 'webhook'
                        ? lang === 'my'
                          ? 'Bot Mode: Webhook Active (24/7)'
                          : 'Bot Mode: Webhook Active'
                        : lang === 'my'
                          ? 'Bot Mode: Live Polling Active (Telegram Bot အသင့်ဖြစ်နေပါပြီ)'
                          : 'Bot Mode: Live Polling Active (Ready)'}
                  </div>
                  <div className="text-[11px] text-slate-600 break-all">
                    {botStatus.activeWebhookUrl
                      ? `Webhook: ${botStatus.activeWebhookUrl}`
                      : `Preview URL: ${botStatus.webhookUrl || 'N/A'}`}
                    {botStatus.telegramLastError ? ` · Error: ${botStatus.telegramLastError}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleEnablePolling}
                    className="px-3 py-1.5 font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap"
                  >
                    {lang === 'my' ? 'Live Polling ဖွင့်မည်' : 'Use Live Polling'}
                  </button>
                  {!botStatus.webhookUrl?.includes('ais-dev-') && (
                    <button
                      type="button"
                      onClick={handleRegisterWebhook}
                      className="px-3 py-1.5 font-medium bg-sky-700 text-white rounded-md hover:bg-sky-800 whitespace-nowrap"
                    >
                      Register Telegram Webhook
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-Account Telegram Bot Generator Link Card */}
              {(() => {
                const resolvedUsername =
                  botStatus.botUsername || branding.telegramBotUsername.replace(/^@/, '');
                const computedInviteLink =
                  botStatus.botInviteLink ||
                  (resolvedUsername && botStatus.botInviteToken
                    ? `https://t.me/${resolvedUsername}?start=gen_${botStatus.botInviteToken}`
                    : '');
                return (
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <Users className="w-4 h-4 text-sky-600" />
                        <span>
                          {lang === 'my'
                            ? 'ကြိုက်တဲ့ Telegram Account မှ /gen လုပ်နိုင်မည့် Bot Link'
                            : 'Multi-Account Telegram Bot Generator Link'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUpdateBotAccess({ rotateInvite: true })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-300 bg-white rounded hover:bg-slate-100"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {lang === 'my' ? 'Link အသစ်ပြောင်း' : 'Rotate Link'}
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-600">
                      {lang === 'my'
                        ? 'အောက်ပါ Bot Link ကို ကြိုက်တဲ့ Telegram Account မှ နှိပ်ဖွင့်ပြီး Start နှိပ်လိုက်တာနဲ့ 30-Day / 90-Day / Lifetime Key များ တိုက်ရိုက်ထုတ်ယူနိုင်ပါမည်။'
                        : 'Open this Bot Link from any Telegram account and tap Start to unlock one-tap license key generation on that account.'}
                    </p>

                    {computedInviteLink ? (
                      <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-md p-2">
                        <code className="font-mono text-[11px] text-slate-800 break-all flex-1">
                          {computedInviteLink}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyText(computedInviteLink, 'bot-invite-link')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 shrink-0"
                        >
                          {copiedId === 'bot-invite-link' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {lang === 'my' ? 'Bot Link ကူးရန်' : 'Copy Bot Link'}
                        </button>
                        <a
                          href={computedInviteLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded text-slate-800 hover:bg-slate-50 shrink-0"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Open
                        </a>
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                        {lang === 'my'
                          ? 'Telegram Bot Username ကို ဘယ်ဘက်တွင် ထည့်သိမ်းပါ (သို့) Telegram Admin Chat တွင် /botlink ဟုရိုက်ပို့၍ Link ယူနိုင်ပါသည်။'
                          : 'Set Telegram Bot Username on the left or send /botlink in your Admin Telegram chat.'}
                      </div>
                    )}

                    <label className="flex items-start gap-2.5 p-2.5 rounded border border-slate-200 bg-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(botStatus.openBotLinkGenMode)}
                        onChange={(e) =>
                          handleUpdateBotAccess({ openBotLinkGenMode: e.target.checked })
                        }
                        className="mt-0.5"
                      />
                      <div className="text-[11px]">
                        <div className="font-semibold text-slate-900">
                          {lang === 'my'
                            ? 'Open Bot Mode: Invite Parameter မပါဘဲ ရိုးရိုး Bot Link မှပါ မည်သည့် Account မဆို Key ထုတ်ခွင့်ပြုမည်'
                            : 'Open Bot Mode: Allow any Telegram account opening the plain Bot Link to generate keys'}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {lang === 'my'
                            ? 'ပိတ်ထားပါက အပေါ်က Bot Link မှ ဝင်ထားသော Account များနှင့် Admin သာ Key ထုတ်နိုင်ပါမည် (ပိုမိုလုံခြုံပါသည်)။'
                            : 'Recommended OFF so only Admin and accounts opened via your Bot Invite Link above can generate keys.'}
                        </div>
                      </div>
                    </label>

                    {(botStatus.authorizedBotChats?.length || 0) > 0 && (
                      <div className="space-y-1 pt-1">
                        <div className="text-[11px] font-semibold text-slate-700">
                          {lang === 'my'
                            ? `Bot Link မှ ခွင့်ပြုထားပြီးသော Account များ (${botStatus.authorizedBotChats?.length})`
                            : `Authorized Bot Accounts (${botStatus.authorizedBotChats?.length})`}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {botStatus.authorizedBotChats?.map((acc) => (
                            <span
                              key={acc.chatId}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-700"
                            >
                              <span>{acc.displayName}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateBotAccess({ removeChatId: acc.chatId })
                                }
                                title="Remove access"
                                className="text-red-600 hover:text-red-800 font-bold"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* GitHub Pages Cloud Sync Status Banner */}
          <div
            className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
              publicKeySynced && (isStaticHostOnly || serverKeysSyncedCount === serverKeysCount)
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            <div className="space-y-0.5">
              <div className="font-semibold">
                {lang === 'my'
                  ? `GitHub Pages Offline Verification: ${publicKeySynced ? 'Synced & Ready' : 'Not Synced Yet'}`
                  : `GitHub Pages Cloud Verification: ${publicKeySynced ? 'Synced & Ready' : 'Sync Required'}`}
              </div>
              <div className="text-[11px] opacity-90">
                {isStaticHostOnly
                  ? lang === 'my'
                    ? `Cloud License စာရင်း (${cloudLicenses.length} ခု) အသင့်ဖြစ်နေပါသည်။ GitHub Page မှ Key အသစ်တိုက်ရိုက်ထုတ်နိုင်ပါသည်။ Telegram Bot Key များ Sync ရန် AI Studio App ကို တစ်ကြိမ်ဖွင့်ပေးပါ။`
                    : `${cloudLicenses.length} key(s) synced in Cloud Firestore. You can generate Cloud keys directly below, or open AI Studio once to sync Telegram Bot keys.`
                  : lang === 'my'
                    ? `Telegram / Server Key (${serverKeysSyncedCount}/${serverKeysCount} ခု) ကို Cloud Firestore သို့ Sync လုပ်ထားပါသည်။`
                    : `Telegram / Server keys synced to Cloud Firestore: ${serverKeysSyncedCount}/${serverKeysCount}`}
              </div>
            </div>
            {!isStaticHostOnly && (
              <button
                type="button"
                disabled={syncingCloud}
                onClick={handleManualCloudSync}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {syncingCloud
                  ? 'Syncing...'
                  : lang === 'my'
                    ? 'Cloud သို့ Sync လုပ်မည်'
                    : 'Sync to Cloud Now'}
              </button>
            )}
          </div>

          {/* Direct Key Generator with Duration + Device Limit */}
          <div className="pt-2 border-t border-slate-100 space-y-3">
            <div className="text-xs font-semibold text-slate-900">
              {lang === 'my'
                ? 'Admin UI မှ License Key ထုတ်ရန် (သက်တမ်း + Device အရေအတွက်)'
                : 'Generate License Key with Duration & Device Limit'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <label className="sm:col-span-3 space-y-1 text-[11px] text-slate-600">
                <span>{lang === 'my' ? 'သက်တမ်း (ရက်)' : 'Days'}</span>
                <input
                  type="number"
                  min={1}
                  max={36500}
                  value={genDays}
                  onChange={(e) => setGenDays(Number(e.target.value) || 30)}
                  className="w-full h-9 px-2.5 text-sm font-mono border border-slate-300 rounded-md"
                />
              </label>
              <label className="sm:col-span-3 space-y-1 text-[11px] text-slate-600">
                <span>{lang === 'my' ? 'Device ကန့်သတ်ချက်' : 'Max Devices'}</span>
                <select
                  value={genDevices}
                  onChange={(e) => setGenDevices(Number(e.target.value))}
                  className="w-full h-9 px-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
                >
                  <option value={1}>1 Device</option>
                  <option value={2}>2 Devices</option>
                  <option value={3}>3 Devices</option>
                  <option value={5}>5 Devices</option>
                  <option value={10}>10 Devices</option>
                </select>
              </label>
              <label className="sm:col-span-4 space-y-1 text-[11px] text-slate-600">
                <span>{lang === 'my' ? 'ဝယ်ယူသူအမည် / Note' : 'Customer Note'}</span>
                <input
                  type="text"
                  placeholder="Customer name"
                  value={genNote}
                  onChange={(e) => setGenNote(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-slate-300 rounded-md"
                />
              </label>
              <div className="sm:col-span-2 flex items-end">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerateKey(genDays, genDevices, genNote)}
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Generate
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { label: '1 Month (30d)', days: 30 },
                { label: '40 Days (40d)', days: 40 },
                { label: '3 Months (90d)', days: 90 },
                { label: '120 Days (120d)', days: 120 },
                { label: '1 Year (365d)', days: 365 },
                { label: 'Lifetime', days: 36500 },
              ].map((preset) => (
                <button
                  key={preset.days}
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerateKey(preset.days, genDevices, genNote)}
                  className="px-2.5 py-1 text-xs border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
                >
                  + {preset.label} ({genDevices} Dev)
                </button>
              ))}
            </div>

            {latestKey && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-xs font-semibold text-emerald-950 break-all">
                    {latestKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(latestKey, 'latest')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-emerald-300 rounded text-emerald-900 shrink-0"
                  >
                    {copiedId === 'latest' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Key
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-900 pt-1 border-t border-emerald-200/70">
                  <span className="truncate font-mono">
                    {activeCustomerUrl}/?key={latestKey}
                    {latestProof ? `&sig=${latestProof}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `${activeCustomerUrl}/?key=${encodeURIComponent(latestKey)}${latestProof ? `&sig=${encodeURIComponent(latestProof)}` : ''}`,
                        'latest-link'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-emerald-300 rounded text-emerald-900 shrink-0"
                  >
                    {copiedId === 'latest-link' ? 'Copied' : 'Copy 1-Click Link'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* License Ledger Table */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-700">
              Issued Licenses & Bound Devices ({mergedKeys.length})
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
              {mergedKeys.length === 0 ? (
                <div className="p-4 text-center text-slate-500">
                  No licenses generated yet.
                </div>
              ) : (
                mergedKeys.map((lic) => (
                  <div
                    key={lic.keyId}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="font-mono font-semibold text-slate-900 truncate">
                        {lic.keyCode || `ID: ${lic.keyId}`} · {lic.planName}
                      </div>
                      <div className="text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{lic.status.toUpperCase()}</span>
                        <span>·</span>
                        <span>Exp {lic.expiresAtIso.slice(0, 10)}</span>
                        <span>·</span>
                        <LicenseCountdownTag
                          expiresAtIso={lic.expiresAtIso}
                          status={lic.status}
                          lang={lang}
                        />
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                          <Laptop className="w-3 h-3" />
                          {lic.boundDevices.length}/{lic.maxDevices} devices
                        </span>
                        {lic.note ? (
                          <>
                            <span>·</span>
                            <span>{lic.note}</span>
                          </>
                        ) : null}
                      </div>
                      {lic.boundDevices.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[11px] font-medium text-slate-600">
                            {lang === 'my' ? 'ယူသုံးထားသော Device:' : 'Bound Devices:'}
                          </span>
                          {lic.boundDevices.map((d) => (
                            <span
                              key={d.deviceId}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-[11px] text-slate-700"
                              title={`Device ID: ${d.deviceId}`}
                            >
                              <Laptop className="w-3 h-3 text-slate-500 shrink-0" />
                              <span className="font-medium">{d.deviceLabel}</span>
                              {d.boundAtIso ? (
                                <span className="text-slate-400 font-mono">
                                  ({d.boundAtIso.slice(0, 10)})
                                </span>
                              ) : null}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">
                          {lang === 'my'
                            ? 'ယူသုံးထားသော Device မရှိသေးပါ (0 device)'
                            : 'No device bound yet'}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {lic.keyCode && (
                        <button
                          type="button"
                          onClick={() => copyText(lic.keyCode!, lic.keyId)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                          title="Copy Key"
                        >
                          {copiedId === lic.keyId ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      {(lic.boundDevices.length > 0 || (isStaticHostOnly && lic.status === 'active')) && (
                        <button
                          type="button"
                          onClick={() => handleResetDevices(lic.keyId)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
                          title="Reset Bound Devices"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset Dev
                        </button>
                      )}
                      {lic.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(lic.keyId)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 border border-red-200 rounded hover:bg-red-50"
                        >
                          <ShieldOff className="w-3 h-3" />
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
