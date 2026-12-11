import { useEffect, useMemo, useState } from 'react';
import {
  Cloud,
  Download,
  FileSpreadsheet,
  Languages,
  LogIn,
  MessageSquarePlus,
  Shield,
  Sun,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { AdminControlPanel } from './components/AdminControlPanel';
import { CustomerRequestModal } from './components/CustomerRequestModal';
import { DatabaseManager } from './components/DatabaseManager';
import { EngineeringGuide } from './components/EngineeringGuide';
import { LicenseGate } from './components/LicenseGate';
import { PlanCountdownBadge } from './components/PlanCountdownBadge';
import { StringSizerWorkspace } from './components/StringSizerWorkspace';
import {
  CLIMATE_PRESETS,
  DEFAULT_INVERTERS,
  DEFAULT_SOLAR_PANELS,
} from './data/defaults';
import { auth, googleProvider, testFirestoreConnection } from './firebase';
import { t } from './i18n/translations';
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
  serializeInvertersCsv,
  serializeSizingReportCsv,
  serializeSolarPanelsCsv,
} from './utils/csv';
import { buildAutoMpptConfigs, calculateStringSizing } from './utils/solarMath';

type ActiveTab = 'sizing' | 'panels' | 'inverters' | 'guide' | 'admin';

const STORAGE_KEYS = {
  lang: 'usd_lang_v1',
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
      return localStorage.getItem(STORAGE_KEYS.lang) === 'my' ? 'my' : 'en';
    } catch {
      return 'en';
    }
  });

  const [adminPortalRequested, setAdminPortalRequested] = useState<boolean>(() =>
    hasAdminPortalUrl()
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    hasAdminPortalUrl() ? 'admin' : 'sizing'
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudConnected, setCloudConnected] = useState(false);

  const [cloudPanels, setCloudPanels] = useState<SolarPanel[]>([]);
  const [cloudInverters, setCloudInverters] = useState<Inverter[]>([]);
  const [branding, setBranding] = useState<SiteBranding>(DEFAULT_BRANDING);
  const [cloudLicenses, setCloudLicenses] = useState<LicenseRecord[]>([]);
  const [equipmentRequests, setEquipmentRequests] = useState<EquipmentRequest[]>([]);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [hasLoadedCloud, setHasLoadedCloud] = useState(false);
  const [brandingLoaded, setBrandingLoaded] = useState(false);

  const [activatedLicense, setActivatedLicense] = useState<ActivatedLicense | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.license);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ActivatedLicense;
      if (parsed.expiresAtIso && new Date(parsed.expiresAtIso).getTime() < Date.now()) {
        localStorage.removeItem(STORAGE_KEYS.license);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  });
  const [lockNotice, setLockNotice] = useState<LicenseLockNotice | null>(null);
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

  const [climate, setClimate] = useState<SiteClimate>(() => ({
    presetId: CLIMATE_PRESETS[0].id,
    minAmbientTempC: CLIMATE_PRESETS[0].minAmbientTempC,
    maxAmbientTempC: CLIMATE_PRESETS[0].maxAmbientTempC,
    cellTempRiseC: CLIMATE_PRESETS[0].cellTempRiseC,
    vocSafetyMarginPct: 0,
  }));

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
      setCloudPanels(list);
      setHasLoadedCloud(true);
    });
    const unsubInverters = subscribeInverters((list) => {
      setCloudInverters(list);
      setHasLoadedCloud(true);
    });
    const unsubBranding = subscribeSiteBranding((b) => {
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
          message:
            lang === 'my'
              ? `သင်၏ License သက်တမ်း (${activatedLicense.expiresAtIso.slice(0, 10)}) ကုန်ဆုံးသွားပါပြီ။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုးပါ။`
              : `Your license expired on ${activatedLicense.expiresAtIso.slice(0, 10)}. Please renew to continue.`,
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
                ? lang === 'my'
                  ? 'သင်၏ License သက်တမ်းကုန်ဆုံးသွားပါပြီ။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုးပါ။'
                  : data.error || 'License expired. Please renew.'
                : data.reason === 'revoked'
                  ? lang === 'my'
                    ? 'ဤ License Key ကို Admin မှ ပိတ်သိမ်းထားပါသည်။'
                    : 'This license key was revoked by the administrator.'
                  : data.reason === 'device_limit'
                    ? lang === 'my'
                      ? `ဤ License Key ကို အခြား Device တွင် အသုံးပြုထားပြီး ဖြစ်ပါသည် (သို့) Admin မှ Device Reset ပြုလုပ်လိုက်ပါပြီ (${data.maxDevices || 1} Device Limit)။`
                      : data.error || 'This license is locked to another device or was reset by the administrator.'
                    : data.error || 'License is no longer valid.',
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
      lang === 'my'
        ? 'ရာသီဥတုနှင့် ကိုက်ညီသော အကောင်းဆုံး MPPT String များ ဖြည့်သွင်းပြီးပါပြီ။'
        : 'Populated safe optimal strings across MPPT channels.'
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
          lang === 'my'
            ? `Domain (${window.location.hostname}) ကို Firebase Console -> Authentication -> Authorized domains တွင် ထည့်ပေးရပါမည်။`
            : `Add ${window.location.hostname} to Firebase Console -> Authentication -> Authorized domains.`
        );
      } else {
        setAdminAuthError(msg);
        showToast(msg);
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast(lang === 'my' ? 'Sign out လုပ်ပြီးပါပြီ။' : 'Signed out.');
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
      lang === 'my'
        ? `License (${lic.planName}) ဖွင့်လှစ်ပြီးပါပြီ။`
        : `License activated (${lic.planName}).`
    );
  };

  const handleExportSolarSample = () => {
    downloadCsvFile(
      'unique_solar_panels_sample.csv',
      serializeSolarPanelsCsv(DEFAULT_SOLAR_PANELS)
    );
    showToast(
      lang === 'my'
        ? 'Solar Sample CSV ဖိုင် ဒေါင်းလုဒ်ဆွဲပြီးပါပြီ။'
        : 'Downloaded unique_solar_panels_sample.csv'
    );
  };

  const handleExportInverterSample = () => {
    downloadCsvFile(
      'unique_solar_inverters_sample.csv',
      serializeInvertersCsv(DEFAULT_INVERTERS)
    );
    showToast(
      lang === 'my'
        ? 'Inverter Sample CSV ဖိုင် ဒေါင်းလုဒ်ဆွဲပြီးပါပြီ။'
        : 'Downloaded unique_solar_inverters_sample.csv'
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
      lang === 'my'
        ? 'String Sizing Report CSV ထုတ်ယူပြီးပါပြီ။'
        : 'Exported string sizing report CSV.'
    );
  };

  // Show Paid License Gate if Admin enabled license requirement and visitor has no active license (unless ?admin=1 / #admin)
  if (branding.requireLicenseForUsers && !isAdmin && !activatedLicense && !adminPortalRequested) {
    return (
      <LicenseGate
        lang={lang}
        branding={branding}
        brandingLoaded={brandingLoaded}
        lockNotice={lockNotice}
        adminAuthError={adminAuthError}
        onActivateLicense={handleActivateLicense}
        onAdminSignIn={handleAdminSignIn}
        onChangeLang={setLang}
      />
    );
  }

  const labels = t(lang);
  const displayBrandName = branding.brandName || 'Unique Solar Design';
  const pendingRequestsCount = equipmentRequests.filter((r) => r.status === 'pending').length;
  const navItems: ReadonlyArray<readonly [ActiveTab, string]> = [
    ['sizing', labels.navSizing],
    ['panels', labels.navPanels],
    ['inverters', labels.navInverters],
    ['guide', labels.navGuide],
    ...(isAdmin ? ([['admin', 'Admin & Bot']] as const) : []),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="bg-slate-950 text-white border-b border-slate-800">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 lg:gap-8">
          {/* Zone 1: Custom Uploaded Logo + Brand Wordmark */}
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

          {/* Zone 2: Concise single-line navigation links (Desktop / Tablet Landscape) */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
            {navItems.map(([tabKey, tabLabel]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  activeTab === tabKey
                    ? 'border-amber-500 text-white font-semibold'
                    : 'border-transparent text-slate-300 hover:text-white'
                }`}
              >
                <span>{tabLabel}</span>
                {tabKey === 'admin' && isAdmin && pendingRequestsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold leading-none rounded bg-red-600 text-white tabular-nums">
                    {pendingRequestsCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single primary action button */}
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

      {/* Mobile & Tablet Nav + Workspace Utility Strip */}
      <div className="bg-white border-b border-slate-200/80">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Phone & Tablet Portrait Tab Bar */}
          <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {navItems.map(([tabKey, tabLabel]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  activeTab === tabKey
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 bg-slate-100/70 hover:bg-slate-100'
                }`}
              >
                <span>{tabLabel}</span>
                {tabKey === 'admin' && isAdmin && pendingRequestsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold leading-none rounded bg-red-600 text-white tabular-nums">
                    {pendingRequestsCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Cloud Sync + Sample CSV Shortcuts */}
          <div className="hidden lg:flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <Cloud className="w-3.5 h-3.5 text-amber-600" />
              {cloudConnected
                ? cloudPanels.length > 0 || cloudInverters.length > 0
                  ? `Cloud Synced · ${cloudPanels.length} Panels · ${cloudInverters.length} Inverters`
                  : hasLoadedCloud
                    ? 'Cloud Connected (Starter Catalog)'
                    : 'Connecting Cloud...'
                : 'Cloud Sync'}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <button
              type="button"
              onClick={handleExportSolarSample}
              className="inline-flex items-center gap-1.5 hover:text-amber-700 font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-amber-600" />
              {labels.exportPanelSample}
            </button>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <button
              type="button"
              onClick={handleExportInverterSample}
              className="inline-flex items-center gap-1.5 hover:text-amber-700 font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-amber-600" />
              {labels.exportInverterSample}
            </button>
          </div>

          {/* Right Utilities: Request Brand + Admin / License Status + Language Switcher */}
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 sm:gap-3 w-full lg:w-auto lg:ml-auto">
            {!isAdmin && (
              <button
                type="button"
                onClick={() => setRequestModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-amber-700" />
                {lang === 'my' ? 'Brand / PDF ပို့ရန်' : 'Request Brand / PDF'}
              </button>
            )}

            {isAdmin ? (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-900 whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5" />
                Admin Active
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
                    message:
                      lang === 'my'
                        ? `သင်၏ License သက်တမ်း (${activatedLicense.expiresAtIso.slice(0, 10)}) ကုန်ဆုံးသွားပါပြီ။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုးပါ။`
                        : `Your license expired on ${activatedLicense.expiresAtIso.slice(0, 10)}. Please renew to continue.`,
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
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Admin Login
              </button>
            )}

            <div className="flex items-center gap-1.5 ml-auto sm:ml-0">
              <Languages className="w-3.5 h-3.5 text-slate-500 hidden sm:block" />
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    lang === 'en'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLang('my')}
                  className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    lang === 'my'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  မြန်မာ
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
            climate={climate}
            onChangeClimate={setClimate}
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

        {activeTab === 'panels' && (
          <DatabaseManager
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
                lang === 'my'
                  ? 'Solar ချပ်ကို Cloud သို့ သိမ်းဆည်းပြီးပါပြီ။'
                  : 'Saved solar panel to Cloud Firestore.'
              );
            }}
            onDeleteItem={async (id) => {
              await deleteSolarPanelCloud(id);
              showToast(lang === 'my' ? 'Cloud မှ ဖျက်ပြီးပါပြီ။' : 'Deleted panel from cloud.');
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
            onExportSampleCsv={handleExportSolarSample}
            onExportCurrentCsv={() =>
              downloadCsvFile('unique_solar_panels_database.csv', serializeSolarPanelsCsv(panels))
            }
            onResetDefaults={async () => {
              if (!auth.currentUser) return;
              await seedDefaultsToCloud(auth.currentUser.uid);
              showToast(
                lang === 'my'
                  ? 'မူလ Solar စာရင်းကို Cloud သို့ ပြန်တင်ပြီးပါပြီ။'
                  : 'Restored default catalog to Cloud Firestore.'
              );
            }}
          />
        )}

        {activeTab === 'inverters' && (
          <DatabaseManager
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
                lang === 'my'
                  ? 'Inverter ကို Cloud သို့ သိမ်းဆည်းပြီးပါပြီ။'
                  : 'Saved inverter to Cloud Firestore.'
              );
            }}
            onDeleteItem={async (id) => {
              await deleteInverterCloud(id);
              showToast(lang === 'my' ? 'Cloud မှ ဖျက်ပြီးပါပြီ။' : 'Deleted inverter from cloud.');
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
            onExportSampleCsv={handleExportInverterSample}
            onExportCurrentCsv={() =>
              downloadCsvFile(
                'unique_solar_inverters_database.csv',
                serializeInvertersCsv(inverters)
              )
            }
            onResetDefaults={async () => {
              if (!auth.currentUser) return;
              await seedDefaultsToCloud(auth.currentUser.uid);
              showToast(
                lang === 'my'
                  ? 'မူလ Inverter စာရင်းကို Cloud သို့ ပြန်တင်ပြီးပါပြီ။'
                  : 'Restored default catalog to Cloud Firestore.'
              );
            }}
          />
        )}

        {activeTab === 'guide' && (
          <EngineeringGuide
            lang={lang}
            onExportSolarSample={handleExportSolarSample}
            onExportInverterSample={handleExportInverterSample}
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
      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>{displayBrandName} · PV String Sizing & MPPT Cloud Platform</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleExportSolarSample}
              className="hover:text-slate-900 transition-colors"
            >
              {labels.exportPanelSample}
            </button>
            <button
              type="button"
              onClick={handleExportInverterSample}
              className="hover:text-slate-900 transition-colors"
            >
              {labels.exportInverterSample}
            </button>
          </div>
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
          className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-md z-50 bg-slate-950 text-white border border-amber-500/40 text-xs font-medium px-4 py-2.5 rounded-md shadow-lg text-center sm:text-left"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
