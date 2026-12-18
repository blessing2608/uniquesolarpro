import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Cpu,
  Download,
  Home,
  Languages,
  Layers,
  LogIn,
  Menu,
  MessageSquarePlus,
  Moon,
  Shield,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { AdminControlPanel } from './components/AdminControlPanel';
import { ComingSoonView } from './components/ComingSoonView';
import { CustomerRequestModal } from './components/CustomerRequestModal';
import { DatabaseManager } from './components/DatabaseManager';
import { LicenseGate } from './components/LicenseGate';
import { PlanCountdownBadge } from './components/PlanCountdownBadge';
import { StringSizerWorkspace } from './components/StringSizerWorkspace';
import {
  CLIMATE_PRESETS,
  DEFAULT_INVERTERS,
  DEFAULT_SOLAR_PANELS,
} from './data/defaults';
import { auth, googleProvider, testFirestoreConnection } from './firebase';
import { pickLang, t } from './i18n/translations';
import {
  ADMIN_EMAIL,
  batchUploadInvertersCloud,
  batchUploadSolarPanelsCloud,
  deleteInverterCloud,
  deleteSolarPanelCloud,
  markEquipmentRequestNotifiedCloud,
  seedDefaultsToCloud,
  subscribeAdminLicenses,
  subscribeEquipmentRequests,
  subscribeInverters,
  subscribeSiteBranding,
  subscribeSolarPanels,
  upsertInverterCloud,
  upsertSolarPanelCloud,
} from './services/cloudSync';
import {
  isStaticHostedFrontend,
  resolveApiUrl,
  syncServerLicenseMetadataToCloud,
  verifyLicenseUniversal,
} from './services/licenseVerifier';
import {
  ActivatedLicense,
  EquipmentRequest,
  Inverter,
  Language,
  LicenseLockNotice,
  LicenseRecord,
  MpptChannelConfig,
  SiteBranding,
  SiteClimate,
  SolarPanel,
} from './types/solar';
import { getDeviceLabel, getOrCreateDeviceId } from './utils/device';
import {
  downloadCsvFile,
  serializeSizingReportCsv,
} from './utils/csv';
import { buildAutoMpptConfigs, calculateStringSizing } from './utils/solarMath';

type ActiveTab =
  | 'sizing'
  | 'load'
  | 'ground-mount'
  | 'roof-mount'
  | 'panels'
  | 'inverters'
  | 'admin';
type ThemeMode = 'light' | 'dark';

const STORAGE_KEYS = {
  lang: 'usd_lang_v1',
  theme: 'usd_theme_v1',
  license: 'usd_activated_license_v1',
};

const DEFAULT_BRANDING: SiteBranding = {
  brandName: 'Unique Solar Design',
  logoDataUrl: '',
  requireLicenseForUsers: true,
  telegramBotUsername: '',
  viberContacts: [],
};

const hasAdminPortalUrl = (): boolean => {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('admin') === '1' || params.has('admin') || window.location.hash === '#admin';
  } catch {
    return false;
  }
};

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.lang);
      if (saved === 'my' || saved === 'zh' || saved === 'en') return saved;
      return 'en';
    } catch {
      return 'en';
    }
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const [adminPortalRequested, setAdminPortalRequested] = useState<boolean>(() =>
    hasAdminPortalUrl()
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    hasAdminPortalUrl() ? 'admin' : 'sizing'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudConnected, setCloudConnected] = useState(false);

  const [cloudPanels, setCloudPanels] = useState<SolarPanel[]>([]);
  const [cloudInverters, setCloudInverters] = useState<Inverter[]>([]);
  const [branding, setBranding] = useState<SiteBranding>(DEFAULT_BRANDING);
  const [cloudLicenses, setCloudLicenses] = useState<LicenseRecord[]>([]);
  const [equipmentRequests, setEquipmentRequests] = useState<EquipmentRequest[]>([]);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [brandingLoaded, setBrandingLoaded] = useState(false);

  const [initialLicenseSession] = useState<{
    license: ActivatedLicense | null;
    lockNotice: LicenseLockNotice | null;
  }>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.license);
      if (!raw) return { license: null, lockNotice: null };
      const parsed = JSON.parse(raw) as ActivatedLicense;
      if (parsed.expiresAtIso && new Date(parsed.expiresAtIso).getTime() < Date.now()) {
        localStorage.removeItem(STORAGE_KEYS.license);
        const expiredDate = parsed.expiresAtIso.slice(0, 10);
        return {
          license: null,
          lockNotice: {
            reason: 'expired',
            expiredAtIso: parsed.expiresAtIso,
            message: pickLang(
              lang,
              `Your license expired on ${expiredDate}. Please purchase a new key via Viber or Telegram to renew.`,
              `သင်၏ License သက်တမ်း (${expiredDate}) ကုန်ဆုံးသွားပါပြီ။ ဆက်လက်အသုံးပြုရန် Viber / Telegram မှတစ်ဆင့် Key အသစ်ဝယ်ယူ၍ သက်တမ်းတိုးပါ။`,
              `您的授权许可已于 ${expiredDate} 到期。请通过 Viber 或 Telegram 购买新密钥续费。`
            ),
          },
        };
      }
      return { license: parsed, lockNotice: null };
    } catch {
      return { license: null, lockNotice: null };
    }
  });
  const [activatedLicense, setActivatedLicense] = useState<ActivatedLicense | null>(
    () => initialLicenseSession.license
  );
  const [lockNotice, setLockNotice] = useState<LicenseLockNotice | null>(
    () => initialLicenseSession.lockNotice
  );
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL
  );

  // Use cloud items if synced, falling back to defaults while cloud catalog hasn't been seeded yet
  const panels = cloudPanels.length > 0 ? cloudPanels : DEFAULT_SOLAR_PANELS;
  const inverters = cloudInverters.length > 0 ? cloudInverters : DEFAULT_INVERTERS;

  const [selectedPanelId, setSelectedPanelId] = useState<string>(
    () => DEFAULT_SOLAR_PANELS[0].id
  );
  const [selectedInverterId, setSelectedInverterId] = useState<string>(
    () => DEFAULT_INVERTERS[1]?.id ?? DEFAULT_INVERTERS[0].id
  );

  const climate: SiteClimate = {
    presetId: CLIMATE_PRESETS[0].id,
    minAmbientTempC: CLIMATE_PRESETS[0].minAmbientTempC,
    maxAmbientTempC: CLIMATE_PRESETS[0].maxAmbientTempC,
    cellTempRiseC: CLIMATE_PRESETS[0].cellTempRiseC,
    vocSafetyMarginPct: 0,
  };

  const [mpptConfigs, setMpptConfigs] = useState<MpptChannelConfig[]>(() =>
    buildAutoMpptConfigs(
      DEFAULT_SOLAR_PANELS[0],
      DEFAULT_INVERTERS[1] ?? DEFAULT_INVERTERS[0],
      {
        presetId: CLIMATE_PRESETS[0].id,
        minAmbientTempC: CLIMATE_PRESETS[0].minAmbientTempC,
        maxAmbientTempC: CLIMATE_PRESETS[0].maxAmbientTempC,
        cellTempRiseC: CLIMATE_PRESETS[0].cellTempRiseC,
        vocSafetyMarginPct: 0,
      }
    )
  );

  const [toast, setToast] = useState<string | null>(null);
  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3400);
  };

  // Boot: verify Firestore connection & listen to Auth
  useEffect(() => {
    void testFirestoreConnection().then((ok) => setCloudConnected(ok));
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsubAuth;
  }, []);

  // Real-time Firestore subscriptions for Solar Panels, Inverters, and Site Branding
  useEffect(() => {
    const unsubPanels = subscribeSolarPanels((list) => {
      setCloudConnected(true);
      setCloudPanels(list);
    });
    const unsubInverters = subscribeInverters((list) => {
      setCloudConnected(true);
      setCloudInverters(list);
    });
    const unsubBranding = subscribeSiteBranding((b) => {
      setCloudConnected(true);
      setBrandingLoaded(true);
      if (b) setBranding(b);
    });
    return () => {
      unsubPanels();
      unsubInverters();
      unsubBranding();
    };
  }, []);

  // Real-time license ledger & customer brand requests for Admin
  useEffect(() => {
    if (!authReady || !isAdmin) {
      setCloudLicenses([]);
      setEquipmentRequests([]);
      return;
    }
    const unsubLic = subscribeAdminLicenses(isAdmin, setCloudLicenses);
    const unsubReq = subscribeEquipmentRequests(isAdmin, setEquipmentRequests);
    return () => {
      unsubLic();
      unsubReq();
    };
  }, [authReady, isAdmin]);

  // Automatically forward un-notified Firestore customer requests to Telegram Admin Bot
  useEffect(() => {
    if (!authReady || !isAdmin || !user) return;
    if (isStaticHostedFrontend() && !import.meta.env.VITE_API_BASE_URL) return;
    const unnotified = equipmentRequests.filter((r) => !r.notifiedTelegram);
    if (unnotified.length === 0) return;

    let cancelled = false;
    const pushAlerts = async () => {
      try {
        const token = await user.getIdToken();
        for (const req of unnotified.slice(0, 10)) {
          if (cancelled) return;
          const res = await fetch(resolveApiUrl('/api/admin/requests/notify-telegram'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              requestId: req.id,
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
          if (res.ok && !cancelled) {
            const payload = (await res.json()) as { sent?: boolean };
            if (payload.sent) {
              await markEquipmentRequestNotifiedCloud(req.id);
            }
          }
        }
      } catch {
        // Non-blocking retry on next snapshot/focus
      }
    };
    void pushAlerts();
    return () => {
      cancelled = true;
    };
  }, [authReady, isAdmin, user?.uid, equipmentRequests]);

  // Background auto-sync of Telegram/server keys & ECDSA public key to Cloud Firestore whenever Admin opens AI Studio
  useEffect(() => {
    if (!authReady || !isAdmin || !user) return;
    if (isStaticHostedFrontend() && !import.meta.env.VITE_API_BASE_URL) return;

    let cancelled = false;
    const syncNow = async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(resolveApiUrl('/api/admin/bot-status'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          customerAppUrl?: string;
          configuredPublicAppUrl?: string;
          publicBackendUrl?: string;
          licensePublicKeyJwk?: string;
          recentKeys?: Array<{
            keyId: string;
            keyHash?: string;
            planName: string;
            durationDays: number;
            maxDevices: number;
            expiresAtIso: string;
            status: 'active' | 'revoked';
            note: string;
          }>;
        };
        if (cancelled) return;
        const savedCloudUrl = (branding.customerAppUrl || '').trim().replace(/\/+$/, '');
        const serverConfiguredUrl = (data.configuredPublicAppUrl || '').trim().replace(/\/+$/, '');
        const hasCustomCloudUrl = Boolean(savedCloudUrl && !savedCloudUrl.includes('.run.app'));

        // Restore saved GitHub Pages URL back to backend after container restarts
        if (hasCustomCloudUrl && !serverConfiguredUrl) {
          void fetch(resolveApiUrl('/api/admin/set-public-url'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ publicAppUrl: savedCloudUrl }),
          }).catch(() => undefined);
        }

        const backendApiUrl =
          data.publicBackendUrl ||
          (window.location.origin.startsWith('https://') ? window.location.origin : undefined);
        await syncServerLicenseMetadataToCloud({
          uid: user.uid,
          recentKeys: data.recentKeys || [],
          cloudLicenses,
          customerAppUrl: serverConfiguredUrl || (hasCustomCloudUrl ? savedCloudUrl : undefined),
          backendApiUrl,
          licensePublicKeyJwk: data.licensePublicKeyJwk,
        });
      } catch {
        // Non-blocking background sync
      }
    };

    void syncNow();
    const timer = window.setInterval(() => void syncNow(), 25_000);
    const onFocus = () => void syncNow();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [authReady, isAdmin, user?.uid, cloudLicenses.length]);

  // Keep selected IDs valid whenever cloud catalog updates
  useEffect(() => {
    if (panels.length > 0 && !panels.some((p) => p.id === selectedPanelId)) {
      setSelectedPanelId(panels[0].id);
    }
  }, [panels, selectedPanelId]);

  useEffect(() => {
    if (inverters.length > 0 && !inverters.some((i) => i.id === selectedInverterId)) {
      setSelectedInverterId(inverters[0].id);
    }
  }, [inverters, selectedInverterId]);

  // Continuously enforce license expiration, device limit, and revocation
  useEffect(() => {
    if (!activatedLicense) return;
    let cancelled = false;

    const lockOut = (notice: LicenseLockNotice) => {
      if (cancelled) return;
      setLockNotice(notice);
      setActivatedLicense(null);
      try {
        localStorage.removeItem(STORAGE_KEYS.license);
      } catch {
        // Ignore storage error
      }
    };

    const verify = async () => {
      // Immediate local expiration check
      if (
        activatedLicense.expiresAtIso &&
        new Date(activatedLicense.expiresAtIso).getTime() < Date.now()
      ) {
        lockOut({
          reason: 'expired',
          expiredAtIso: activatedLicense.expiresAtIso,
          message: pickLang(
            lang,
            `Your license expired on ${activatedLicense.expiresAtIso.slice(0, 10)}. Please renew to continue.`,
            `သင်၏ License သက်တမ်း (${activatedLicense.expiresAtIso.slice(0, 10)}) ကုန်ဆုံးသွားပါပြီ။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုးပါ။`,
            `您的授权许可已于 ${activatedLicense.expiresAtIso.slice(0, 10)} 到期，请续费后继续使用。`
          ),
        });
        return;
      }

      try {
        const data = await verifyLicenseUniversal({
          licenseKey: activatedLicense.licenseKey,
          proofSig: activatedLicense.proofSig,
          deviceId: getOrCreateDeviceId(),
          deviceLabel: getDeviceLabel(),
          branding,
          strictDeviceCheck: false,
        });
        if (!data.valid) {
          lockOut({
            reason: data.reason || 'invalid',
            expiredAtIso: data.expiresAtIso,
            message:
              data.reason === 'expired'
                ? pickLang(
                    lang,
                    data.error || 'License expired. Please renew.',
                    'သင်၏ License သက်တမ်းကုန်ဆုံးသွားပါပြီ။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုးပါ။',
                    '授权许可已过期，请续费后继续使用。'
                  )
                : data.reason === 'revoked'
                  ? pickLang(
                      lang,
                      'This license key was revoked by the administrator.',
                      'ဤ License Key ကို Admin မှ ပိတ်သိမ်းထားပါသည်။',
                      '此授权密钥已被管理员吊销。'
                    )
                  : data.reason === 'device_limit'
                    ? pickLang(
                        lang,
                        data.error || 'This license is locked to another device or was reset by the administrator.',
                        `ဤ License Key ကို အခြား Device တွင် အသုံးပြုထားပြီး ဖြစ်ပါသည် (သို့) Admin မှ Device Reset ပြုလုပ်လိုက်ပါပြီ (${data.maxDevices || 1} Device Limit)။`,
                        `此授权密钥已绑定到其他设备或已被管理员重置（设备上限 ${data.maxDevices || 1} 台）。`
                      )
                    : data.error ||
                      pickLang(
                        lang,
                        'License is no longer valid.',
                        'License သည် တရားဝင်ခြင်း မရှိတော့ပါ။',
                        '授权许可已失效。'
                      ),
          });
          return;
        }
      } catch {
        // Keep active session if temporarily offline (local expiration still enforced above)
      }
    };

    void verify();
    const intervalId = window.setInterval(() => {
      void verify();
    }, 300_000);
    const onFocus = () => {
      void verify();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [activatedLicense?.keyId, activatedLicense?.expiresAtIso, branding.licensePublicKeyJwk, lang]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.lang, lang);
    } catch {
      // Ignore storage issues
    }
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      // Ignore storage issues
    }
  }, [theme]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  // Sync document title with uploaded brandName
  useEffect(() => {
    document.title = `${branding.brandName || 'Unique Solar Design'} — PV String Sizing & MPPT Calculator`;
  }, [branding.brandName]);

  // Listen for #admin / ?admin=1 navigation so Admin can always reach Sign-In even with a test license active
  useEffect(() => {
    const onUrlChange = () => {
      if (hasAdminPortalUrl()) {
        setAdminPortalRequested(true);
        setActiveTab('admin');
      }
    };
    window.addEventListener('hashchange', onUrlChange);
    window.addEventListener('popstate', onUrlChange);
    return () => {
      window.removeEventListener('hashchange', onUrlChange);
      window.removeEventListener('popstate', onUrlChange);
    };
  }, []);

  // Ensure licensed customers never stay on the Admin tab unless explicitly using Admin URL
  useEffect(() => {
    if (activeTab === 'admin' && !isAdmin && activatedLicense && !adminPortalRequested) {
      setActiveTab('sizing');
    }
  }, [activeTab, isAdmin, activatedLicense, adminPortalRequested]);

  const selectedPanel = useMemo(
    () => panels.find((p) => p.id === selectedPanelId) ?? panels[0] ?? null,
    [panels, selectedPanelId]
  );

  const selectedInverter = useMemo(
    () => inverters.find((i) => i.id === selectedInverterId) ?? inverters[0] ?? null,
    [inverters, selectedInverterId]
  );

  const handleSelectInverter = (nextId: string) => {
    setSelectedInverterId(nextId);
    const nextInv = inverters.find((i) => i.id === nextId);
    if (nextInv && selectedPanel) {
      setMpptConfigs(buildAutoMpptConfigs(selectedPanel, nextInv, climate));
    }
  };

  const handleSelectPanel = (nextId: string) => {
    setSelectedPanelId(nextId);
    const nextPanel = panels.find((p) => p.id === nextId);
    if (nextPanel && selectedInverter) {
      setMpptConfigs(buildAutoMpptConfigs(nextPanel, selectedInverter, climate));
    }
  };

  const handleAutoFillMppts = () => {
    if (!selectedPanel || !selectedInverter) return;
    setMpptConfigs(buildAutoMpptConfigs(selectedPanel, selectedInverter, climate));
    showToast(
      pickLang(
        lang,
        'Populated safe optimal strings across MPPT channels.',
        'ရာသီဥတုနှင့် ကိုက်ညီသော အကောင်းဆုံး MPPT String များ ဖြည့်သွင်းပြီးပါပြီ။',
        '已自动填充适配各 MPPT 通道的安全组串方案。'
      )
    );
  };

  const handleClearMppts = () => {
    if (!selectedInverter) return;
    setMpptConfigs(
      Array.from({ length: selectedInverter.mpptCount }, (_, idx) => ({
        mpptIndex: idx + 1,
        stringsCount: 0,
        panelsPerString: 0,
        stringPanels: [],
      }))
    );
  };

  const summary = useMemo(() => {
    if (!selectedPanel || !selectedInverter) return null;
    const normalizedConfigs: MpptChannelConfig[] = Array.from(
      { length: selectedInverter.mpptCount },
      (_, idx) => {
        const existing = mpptConfigs.find((c) => c.mpptIndex === idx + 1);
        return (
          existing ?? {
            mpptIndex: idx + 1,
            stringsCount: 0,
            panelsPerString: 0,
            stringPanels: [],
          }
        );
      }
    );
    return calculateStringSizing(selectedPanel, selectedInverter, climate, normalizedConfigs);
  }, [selectedPanel, selectedInverter, climate, mpptConfigs]);

  const handleAdminSignIn = async () => {
    setAdminAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setAdminAuthError(null);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        setAdminAuthError('unauthorized-domain');
        showToast(
          pickLang(
            lang,
            `Add ${window.location.hostname} to Firebase Console -> Authentication -> Authorized domains.`,
            `Domain (${window.location.hostname}) ကို Firebase Console -> Authentication -> Authorized domains တွင် ထည့်ပေးရပါမည်။`,
            `请将域名 ${window.location.hostname} 添加到 Firebase Console -> Authentication -> Authorized domains。`
          )
        );
      } else {
        setAdminAuthError(msg);
        showToast(msg);
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast(pickLang(lang, 'Signed out.', 'Sign out လုပ်ပြီးပါပြီ။', '已退出登录。'));
  };

  const handleActivateLicense = (lic: ActivatedLicense) => {
    setLockNotice(null);
    setActivatedLicense(lic);
    try {
      localStorage.setItem(STORAGE_KEYS.license, JSON.stringify(lic));
    } catch {
      // Ignore storage error
    }
    showToast(
      pickLang(
        lang,
        `License activated (${lic.planName}).`,
        `License (${lic.planName}) ဖွင့်လှစ်ပြီးပါပြီ။`,
        `授权已激活 (${lic.planName})。`
      )
    );
  };

  const handleExportSizingReport = () => {
    if (!selectedPanel || !selectedInverter || !summary) return;
    const csv = serializeSizingReportCsv(selectedPanel, selectedInverter, climate, summary);
    const slug = `${selectedInverter.manufacturer}_${selectedInverter.model}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_');
    downloadCsvFile(`unique_solar_sizing_${slug}.csv`, csv);
    showToast(
      pickLang(
        lang,
        'Exported string sizing report CSV.',
        'String Sizing Report CSV ထုတ်ယူပြီးပါပြီ။',
        '已导出组串设计 CSV 报告。'
      )
    );
  };

  // Show Paid License Gate if Admin enabled license requirement and visitor has no active license (unless ?admin=1 / #admin)
  if (branding.requireLicenseForUsers && !isAdmin && !activatedLicense && !adminPortalRequested) {
    return (
      <LicenseGate
        lang={lang}
        theme={theme}
        branding={branding}
        brandingLoaded={brandingLoaded}
        lockNotice={lockNotice}
        adminAuthError={adminAuthError}
        onActivateLicense={handleActivateLicense}
        onAdminSignIn={handleAdminSignIn}
        onChangeLang={setLang}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const labels = t(lang);
  const displayBrandName = branding.brandName || 'Unique Solar Design';
  const pendingRequestsCount = equipmentRequests.filter((r) => r.status === 'pending').length;
  const adminTabLabel = pickLang(lang, 'Admin & Bot', 'Admin & Bot', '管理与机器人');

  const comingSoonText = pickLang(lang, 'Coming Soon', 'မကြာမီ လာမည်', '即将推出');

  const navItems: ReadonlyArray<{
    key: ActiveTab;
    label: string;
    subtitle?: string;
    icon: typeof Zap;
  }> = [
    { key: 'sizing', label: labels.navSizing, icon: Zap },
    {
      key: 'load',
      label: labels.navLoadCalc,
      subtitle: comingSoonText,
      icon: Calculator,
    },
    {
      key: 'ground-mount',
      label: labels.navGroundMount,
      subtitle: comingSoonText,
      icon: Layers,
    },
    {
      key: 'roof-mount',
      label: labels.navRoofMount,
      subtitle: comingSoonText,
      icon: Home,
    },
    { key: 'panels', label: labels.navPanels, icon: Sun },
    { key: 'inverters', label: labels.navInverters, icon: Cpu },
    ...(isAdmin ? [{ key: 'admin' as const, label: adminTabLabel, icon: Shield }] : []),
  ];

  const handleSelectNav = (tab: ActiveTab) => {
    setActiveTab(tab);
    setSidebarOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Clean Top Bar: Menu Trigger + Brand Logo on Left, Export Action on Right */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          {/* Left: Slide Menu Trigger + Brand Wordmark */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={pickLang(lang, 'Open navigation menu', 'မီနူးဖွင့်ရန်', '打开导航菜单')}
              aria-expanded={sidebarOpen}
              className="relative w-9 h-9 inline-flex items-center justify-center rounded-md border border-slate-800 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
              {isAdmin && pendingRequestsCount > 0 && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-600 ring-2 ring-slate-950" />
              )}
            </button>

            <a
              href="#sizing"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('sizing');
              }}
              className="flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-lg font-bold tracking-tight text-white min-w-0"
            >
              {branding.logoDataUrl ? (
                <img
                  src={branding.logoDataUrl}
                  alt={displayBrandName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded object-contain bg-white p-0.5 shrink-0"
                />
              ) : (
                <span className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-amber-500 text-slate-950 inline-flex items-center justify-center shrink-0">
                  <Sun className="w-4 h-4" />
                </span>
              )}
              <span className="truncate">{displayBrandName}</span>
            </a>
          </div>

          {/* Right: Single Primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleExportSizingReport}
              disabled={!summary}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{labels.exportReport}</span>
              <span className="sm:hidden">CSV</span>
            </button>
          </div>
        </div>
      </header>

      {/* Left Slide-Out Navigation Drawer */}
      <div
        className={`fixed inset-0 z-50 transition-opacity duration-200 ${
          sidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden={!sidebarOpen}
      >
        <div
          onClick={() => setSidebarOpen(false)}
          className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs"
        />

        <aside
          role="dialog"
          aria-modal="true"
          aria-label={pickLang(lang, 'Navigation menu', 'လမ်းညွှန်မီနူး', '导航菜单')}
          className={`relative h-full w-80 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col transition-transform duration-200 ease-out ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Drawer Header */}
          <div className="h-14 sm:h-16 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-950 text-white shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              {branding.logoDataUrl ? (
                <img
                  src={branding.logoDataUrl}
                  alt={displayBrandName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded object-contain bg-white p-0.5 shrink-0"
                />
              ) : (
                <span className="w-7 h-7 rounded bg-amber-500 text-slate-950 inline-flex items-center justify-center shrink-0">
                  <Sun className="w-4 h-4" />
                </span>
              )}
              <span className="font-display text-sm font-bold tracking-tight truncate">
                {displayBrandName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label={pickLang(lang, 'Close menu', 'မီနူးပိတ်ရန်', '关闭菜单')}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Drawer Navigation Links */}
          <nav className="flex-1 overflow-y-auto p-3 space-y-1">
            <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
              {pickLang(lang, 'Menu', 'မီနူး', '菜单')}
            </div>

            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelectNav(item.key)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                    isActive
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-start gap-3 min-w-0 flex-1">
                    <Icon
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        isActive
                          ? 'text-amber-400 dark:text-slate-950'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block leading-snug">{item.label}</span>
                      {item.subtitle && (
                        <span
                          className={`block text-[11px] font-semibold mt-0.5 ${
                            isActive
                              ? 'text-amber-300 dark:text-slate-800'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {item.subtitle}
                        </span>
                      )}
                    </span>
                  </span>
                  {item.key === 'admin' && isAdmin && pendingRequestsCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold leading-none rounded bg-red-600 text-white tabular-nums shrink-0">
                      {pendingRequestsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Drawer Footer: Quick Actions & Theme/Language Controls */}
          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-950/60 shrink-0">
            {!isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  setRequestModalOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25 transition-colors"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                {pickLang(lang, 'Request Brand / PDF', 'Brand / PDF ပို့ရန်', '申请添加品牌 / PDF')}
              </button>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600 dark:text-slate-400">
                {pickLang(lang, 'Appearance', 'အရောင်မုဒ်', '外观主题')}
              </span>
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-slate-700" />
                    <span>Dark</span>
                  </>
                )}
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-600 dark:text-slate-400 block">
                {pickLang(lang, 'Language', 'ဘာသာစကား', '界面语言')}
              </span>
              <div className="grid grid-cols-3 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md border border-slate-300/70 dark:border-slate-700">
                {(['en', 'my', 'zh'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`py-1 text-xs font-medium rounded transition-colors ${
                      lang === code
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white font-semibold'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {code === 'en' ? 'English' : code === 'my' ? 'မြန်မာ' : '中文'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Workspace Utility Strip (Active Screen Context + License + Quick Controls) */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 hidden sm:flex items-center gap-1.5">
            <span>{navItems.find((n) => n.key === activeTab)?.label}</span>
            {(activeTab === 'load' || activeTab === 'ground-mount' || activeTab === 'roof-mount') && (
              <span className="text-amber-700 dark:text-amber-400">
                · {comingSoonText}
              </span>
            )}
          </div>

          {/* Right Utilities: Request Brand + Admin / License Status + Theme + Language Switcher */}
          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto sm:ml-auto">
            {!isAdmin && (
              <button
                type="button"
                onClick={() => setRequestModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                {pickLang(lang, 'Request Brand / PDF', 'Brand / PDF ပို့ရန်', '申请品牌 / PDF')}
              </button>
            )}

            {isAdmin ? (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-300 whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5" />
                {pickLang(lang, 'Admin Active', 'Admin Active', '管理员已登录')}
                {pendingRequestsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold leading-none rounded bg-red-600 text-white tabular-nums">
                    {pendingRequestsCount}
                  </span>
                )}
              </button>
            ) : activatedLicense ? (
              <PlanCountdownBadge
                license={activatedLicense}
                lang={lang}
                onExpired={() => {
                  setLockNotice({
                    reason: 'expired',
                    expiredAtIso: activatedLicense.expiresAtIso,
                    message: pickLang(
                      lang,
                      `Your license expired on ${activatedLicense.expiresAtIso.slice(0, 10)}. Please renew to continue.`,
                      `သင်၏ License သက်တမ်း (${activatedLicense.expiresAtIso.slice(0, 10)}) ကုန်ဆုံးသွားပါပြီ။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုးပါ။`,
                      `您的授权许可已于 ${activatedLicense.expiresAtIso.slice(0, 10)} 到期，请续费后继续使用。`
                    ),
                  });
                  setActivatedLicense(null);
                  try {
                    localStorage.removeItem(STORAGE_KEYS.license);
                  } catch {
                    // Ignore storage error
                  }
                }}
              />
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                {pickLang(lang, 'Admin Login', 'Admin Login', '管理员登录')}
              </button>
            )}

            <div className="flex items-center gap-1.5 ml-auto sm:ml-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 bg-slate-100 text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-white dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden sm:inline">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-slate-700" />
                    <span className="hidden sm:inline">Dark</span>
                  </>
                )}
              </button>

              <Languages className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 hidden sm:block" />
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    lang === 'en'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('my')}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    lang === 'my'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  မြန်မာ
                </button>
                <button
                  type="button"
                  onClick={() => setLang('zh')}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    lang === 'zh'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  中文
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {activeTab === 'sizing' && (
          <StringSizerWorkspace
            lang={lang}
            panels={panels}
            inverters={inverters}
            selectedPanelId={selectedPanel?.id ?? ''}
            selectedInverterId={selectedInverter?.id ?? ''}
            onSelectPanel={handleSelectPanel}
            onSelectInverter={handleSelectInverter}
            mpptConfigs={mpptConfigs}
            onChangeMpptConfigs={setMpptConfigs}
            onAutoFillMppts={handleAutoFillMppts}
            onClearMppts={handleClearMppts}
            summary={summary}
            onOpenPanelDb={() => setActiveTab('panels')}
            onOpenInverterDb={() => setActiveTab('inverters')}
            onExportReport={handleExportSizingReport}
          />
        )}

        {(activeTab === 'load' || activeTab === 'ground-mount' || activeTab === 'roof-mount') && (
          <ComingSoonView feature={activeTab} lang={lang} />
        )}

        {activeTab === 'panels' && (
          <DatabaseManager
            key="panels"
            mode="panels"
            lang={lang}
            isAdmin={isAdmin}
            onOpenRequestModal={() => setRequestModalOpen(true)}
            items={panels}
            selectedId={selectedPanel?.id ?? ''}
            onSelectForSizing={(id) => {
              handleSelectPanel(id);
              setActiveTab('sizing');
            }}
            onSaveItem={async (item) => {
              if (!auth.currentUser) return;
              await upsertSolarPanelCloud(item, auth.currentUser.uid);
              showToast(
                pickLang(
                  lang,
                  'Saved solar panel to Cloud Firestore.',
                  'Solar ချပ်ကို Cloud သို့ သိမ်းဆည်းပြီးပါပြီ။',
                  '已将光伏组件保存到云端数据库。'
                )
              );
            }}
            onDeleteItem={async (id) => {
              await deleteSolarPanelCloud(id);
              showToast(
                pickLang(lang, 'Deleted panel from cloud.', 'Cloud မှ ဖျက်ပြီးပါပြီ။', '已从云端删除该组件。')
              );
            }}
            onImportItems={async (imported, replace) => {
              if (!auth.currentUser) return;
              await batchUploadSolarPanelsCloud(
                imported,
                replace,
                cloudPanels.map((p) => p.id),
                auth.currentUser.uid
              );
              if (imported[0]) setSelectedPanelId(imported[0].id);
            }}
            onResetDefaults={async () => {
              if (!auth.currentUser) return;
              await seedDefaultsToCloud(auth.currentUser.uid);
              showToast(
                pickLang(
                  lang,
                  'Restored default catalog to Cloud Firestore.',
                  'မူလ Solar စာရင်းကို Cloud သို့ ပြန်တင်ပြီးပါပြီ။',
                  '已恢复默认组件目录至云端数据库。'
                )
              );
            }}
          />
        )}

        {activeTab === 'inverters' && (
          <DatabaseManager
            key="inverters"
            mode="inverters"
            lang={lang}
            isAdmin={isAdmin}
            onOpenRequestModal={() => setRequestModalOpen(true)}
            items={inverters}
            selectedId={selectedInverter?.id ?? ''}
            onSelectForSizing={(id) => {
              handleSelectInverter(id);
              setActiveTab('sizing');
            }}
            onSaveItem={async (item) => {
              if (!auth.currentUser) return;
              await upsertInverterCloud(item, auth.currentUser.uid);
              showToast(
                pickLang(
                  lang,
                  'Saved inverter to Cloud Firestore.',
                  'Inverter ကို Cloud သို့ သိမ်းဆည်းပြီးပါပြီ။',
                  '已将逆变器保存到云端数据库。'
                )
              );
            }}
            onDeleteItem={async (id) => {
              await deleteInverterCloud(id);
              showToast(
                pickLang(lang, 'Deleted inverter from cloud.', 'Cloud မှ ဖျက်ပြီးပါပြီ။', '已从云端删除该逆变器。')
              );
            }}
            onImportItems={async (imported, replace) => {
              if (!auth.currentUser) return;
              await batchUploadInvertersCloud(
                imported,
                replace,
                cloudInverters.map((i) => i.id),
                auth.currentUser.uid
              );
              if (imported[0]) handleSelectInverter(imported[0].id);
            }}
            onResetDefaults={async () => {
              if (!auth.currentUser) return;
              await seedDefaultsToCloud(auth.currentUser.uid);
              showToast(
                pickLang(
                  lang,
                  'Restored default catalog to Cloud Firestore.',
                  'မူလ Inverter စာရင်းကို Cloud သို့ ပြန်တင်ပြီးပါပြီ။',
                  '已恢复默认逆变器目录至云端数据库。'
                )
              );
            }}
          />
        )}

        {activeTab === 'admin' && (isAdmin || !activatedLicense || adminPortalRequested) && (
          <AdminControlPanel
            lang={lang}
            user={user}
            isAdmin={isAdmin}
            branding={branding}
            cloudConnected={cloudConnected}
            panelsCount={cloudPanels.length}
            invertersCount={cloudInverters.length}
            cloudLicenses={cloudLicenses}
            equipmentRequests={equipmentRequests}
            adminAuthError={adminAuthError}
            onSignIn={handleAdminSignIn}
            onSignOut={handleSignOut}
            onToast={showToast}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 mt-auto">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>{displayBrandName}</span>
        </div>
      </footer>

      <CustomerRequestModal
        open={requestModalOpen}
        lang={lang}
        branding={branding}
        activatedLicense={activatedLicense}
        onClose={() => setRequestModalOpen(false)}
        onSubmitted={(msg) => showToast(msg)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-md z-50 bg-slate-950 dark:bg-slate-900 text-white border border-amber-500/40 text-xs font-medium px-4 py-2.5 rounded-md shadow-lg text-center sm:text-left"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
