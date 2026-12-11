import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  MessageCircle,
  PhoneCall,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import {
  ActivatedLicense,
  Language,
  LicenseLockNotice,
  SiteBranding,
} from '../types/solar';
import { verifyLicenseUniversal } from '../services/licenseVerifier';
import { getDeviceLabel, getOrCreateDeviceId } from '../utils/device';
import { buildViberChatUrl } from '../utils/viber';
import solarArrayHeroImg from '../assets/images/solar_array_hero_1796565359671.jpg';

interface LicenseGateProps {
  lang: Language;
  branding: SiteBranding;
  brandingLoaded?: boolean;
  lockNotice?: LicenseLockNotice | null;
  adminAuthError?: string | null;
  onActivateLicense: (lic: ActivatedLicense) => void;
  onAdminSignIn: () => Promise<void>;
  onChangeLang: (lang: Language) => void;
}

export const LicenseGate: React.FC<LicenseGateProps> = ({
  lang,
  branding,
  brandingLoaded = false,
  lockNotice,
  adminAuthError,
  onActivateLicense,
  onAdminSignIn,
  onChangeLang,
}) => {
  const [keyInput, setKeyInput] = useState('');
  const [proofSig, setProofSig] = useState<string | undefined>(undefined);
  const [pendingUrlActivation, setPendingUrlActivation] = useState(false);
  const pendingUrlPayloadRef = useRef<{ key: string; sig?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const deviceId = getOrCreateDeviceId();
  const deviceLabel = getDeviceLabel();

  const verifyAndActivate = async (rawKey: string, sigOverride?: string) => {
    const trimmed = rawKey.trim().toUpperCase();
    if (!trimmed) return;

    setLoading(true);
    setError(null);
    setErrorReason(null);

    try {
      const data = await verifyLicenseUniversal({
        licenseKey: trimmed,
        proofSig: sigOverride,
        deviceId,
        deviceLabel,
        branding,
        strictDeviceCheck: true,
      });

      if (!data.valid || !data.keyId) {
        setErrorReason(data.reason || 'invalid');
        if (data.reason === 'expired') {
          setError(
            lang === 'my'
              ? `ဤ License Key သည် သက်တမ်းကုန်ဆုံးသွားပါပြီ (${data.expiresAtIso?.slice(0, 10) || ''})။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုး Key အသစ်ထည့်ပါ။`
              : data.error || 'This license key has expired. Please renew to continue.'
          );
        } else if (data.reason === 'device_limit') {
          const boundInfo =
            data.boundDeviceLabels && data.boundDeviceLabels.length > 0
              ? ` (${data.boundDeviceLabels.join(', ')})`
              : '';
          setError(
            lang === 'my'
              ? `ဤ License Key / Link ကို အခြား Device${boundInfo} တွင် ဝင်ရောက်အသုံးပြုပြီး ဖြစ်ပါသည်။ ခွင့်ပြုထားသော (${data.maxDevices || 1} Device) ပြည့်သွားပြီဖြစ်၍ နောက်ထပ် Device ဖြင့် ဝင်၍မရပါ။ Admin ထံ Device Reset တောင်းဆိုပါ။`
              : data.error ||
                `This license key / link is already bound to another device${boundInfo}. Maximum device limit (${data.maxDevices || 1}) reached.`
          );
        } else if (data.reason === 'revoked') {
          setError(
            lang === 'my'
              ? 'ဤ License Key ကို Admin မှ ပိတ်သိမ်းထားပါသည်။'
              : 'This license key has been revoked by the administrator.'
          );
        } else if (data.reason === 'unverified_offline') {
          setError(
            lang === 'my'
              ? 'ဤ Key ကို Cloud ထဲသို့ Sync မလုပ်ရသေးပါ (သို့မဟုတ်) အင်တာနက်ချိတ်ဆက်မှု/Cloud Device Lock စစ်ဆေးမှု မအောင်မြင်ပါ။ Telegram Bot မှ "1-Click Open" Link ကို တိုက်ရိုက်နှိပ်ဖွင့်ပါ (သို့) အင်တာနက်စစ်ဆေးပြီး ပြန်ကြိုးစားပါ။'
              : data.error ||
                'Unable to verify this key or device lock offline. Check internet connection, open the Telegram "1-Click Open" link, or ask Admin to sync keys.'
          );
        } else {
          setError(
            lang === 'my'
              ? data.error || 'License Key မှားယွင်းနေပါသည်။'
              : data.error || 'Invalid license key.'
          );
        }
        return;
      }

      onActivateLicense({
        licenseKey: trimmed,
        keyId: data.keyId,
        planName: data.planName || 'Pro License',
        maxDevices: data.maxDevices || 1,
        expiresAtIso: data.expiresAtIso || '',
        activatedAtIso: new Date().toISOString(),
        proofSig: sigOverride,
      });
    } catch {
      setError(
        lang === 'my'
          ? 'License Key စစ်ဆေး၍ မရပါ။ အင်တာနက်ချိတ်ဆက်မှုကို စစ်ဆေးပါ။'
          : 'Unable to verify license key.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlKey = params.get('key');
      const urlSig = params.get('sig');
      if (urlKey) {
        const cleanedKey = urlKey.trim().toUpperCase();
        const cleanedSig = urlSig ? urlSig.trim() : undefined;
        setKeyInput(cleanedKey);
        if (cleanedSig) {
          setProofSig(cleanedSig);
        }
        pendingUrlPayloadRef.current = { key: cleanedKey, sig: cleanedSig };
        setPendingUrlActivation(true);

        params.delete('key');
        params.delete('sig');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {
      // Ignore URL parse error
    }
  }, []);

  useEffect(() => {
    if (!pendingUrlActivation || !pendingUrlPayloadRef.current) return;

    const triggerActivation = () => {
      const payload = pendingUrlPayloadRef.current;
      pendingUrlPayloadRef.current = null;
      setPendingUrlActivation(false);
      if (payload) {
        void verifyAndActivate(payload.key, payload.sig);
      }
    };

    if (brandingLoaded) {
      triggerActivation();
      return;
    }

    const fallbackTimer = window.setTimeout(triggerActivation, 2800);
    return () => window.clearTimeout(fallbackTimer);
  }, [pendingUrlActivation, brandingLoaded]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await verifyAndActivate(keyInput, proofSig);
  };

  const botLink = branding.telegramBotUsername
    ? `https://t.me/${branding.telegramBotUsername.replace(/^@/, '')}`
    : null;

  const viberContacts = (branding.viberContacts || []).filter(
    (c) => c.phone.trim().length >= 3
  );

  const handleCopyPhone = async (phone: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(phone.trim());
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const activeNotice = error
    ? { reason: errorReason, message: error }
    : lockNotice
      ? { reason: lockNotice.reason, message: lockNotice.message }
      : null;

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      <div className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {branding.logoDataUrl ? (
            <img
              src={branding.logoDataUrl}
              alt={branding.brandName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-md object-contain bg-white/95 p-0.5 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-md bg-amber-500 flex items-center justify-center text-slate-950 shrink-0">
              <Sun className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          )}
          <span className="font-display text-base sm:text-lg font-bold tracking-tight truncate">
            {branding.brandName || 'Unique Solar Design'}
          </span>
        </div>

        <div className="inline-flex items-center p-0.5 bg-slate-900 rounded-md border border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => onChangeLang('en')}
            className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded ${
              lang === 'en' ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => onChangeLang('my')}
            className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded ${
              lang === 'my' ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
            }`}
          >
            မြန်မာ
          </button>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center px-3 sm:px-6 py-4 sm:py-8">
        <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-12 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          {/* Solar Visual Pane */}
          <div className="md:col-span-5 lg:col-span-6 relative min-h-[190px] sm:min-h-[240px] flex flex-col justify-end p-5 sm:p-6 overflow-hidden bg-slate-900">
            <img
              src={solarArrayHeroImg}
              alt="Commercial rooftop solar photovoltaic array"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/65 to-slate-950/20" />
            <div className="relative z-10 space-y-1.5 sm:space-y-2">
              <p className="text-xs font-medium text-amber-400">
                {lang === 'my'
                  ? 'Paid Solar Engineering Software'
                  : 'Professional PV Engineering Suite'}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white text-balance">
                {branding.brandName || 'Unique Solar Design'}
              </h1>
              <p className="text-xs text-slate-200 leading-relaxed">
                {lang === 'my'
                  ? 'ရာသီဥတု ပူ/အေး အခြေအနေအလိုက် Safe String Size တွက်ချက်ခြင်း နှင့် Cloud Database စနစ်ကို အသုံးပြုရန် License Key ထည့်သွင်းပါ။'
                  : 'Activate your license key to unlock real-time cloud module catalogs, thermal string sizing, and MPPT array validation.'}
              </p>
            </div>
          </div>

          {/* License Activation / Renewal Form */}
          <div className="md:col-span-7 lg:col-span-6 p-5 sm:p-6 lg:p-8 flex flex-col justify-between bg-white text-slate-900">
            <div className="space-y-5">
              <div className="flex items-center gap-2 text-amber-700 text-xs font-semibold">
                <Lock className="w-4 h-4" />
                <span>
                  {activeNotice?.reason === 'expired'
                    ? lang === 'my'
                      ? 'သက်တမ်းကုန်ဆုံးသွားပါပြီ — သက်တမ်းတိုးပါ'
                      : 'License Expired — Renewal Required'
                    : lang === 'my'
                      ? 'License Key အသက်သွင်းရန်'
                      : 'License Activation'}
                </span>
              </div>

              {activeNotice && (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">
                      {activeNotice.reason === 'expired'
                        ? lang === 'my'
                          ? 'သက်တမ်းကုန်ဆုံးသွားပါပြီ (သက်တမ်းတိုးပါ)'
                          : 'Subscription Expired — Please Renew'
                        : activeNotice.reason === 'device_limit'
                          ? lang === 'my'
                            ? 'Device Limit ပြည့်သွားပါပြီ'
                            : 'Device Limit Reached'
                          : lang === 'my'
                            ? 'အသုံးပြုခွင့် ငြင်းပယ်ခံရသည်'
                            : 'Activation Error'}
                    </div>
                    <p>{activeNotice.message}</p>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    {lang === 'my'
                      ? 'Telegram Bot မှ ရရှိသော License Key ထည့်ပါ'
                      : 'Enter License Key (USD-...)'}
                  </span>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={keyInput}
                      onChange={(e) => {
                        setKeyInput(e.target.value);
                        setProofSig(undefined);
                      }}
                      placeholder="USD-PRO30D-20270106-D1-..."
                      className="w-full h-11 pl-9 pr-3 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
                    />
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-10 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {loading
                    ? lang === 'my'
                      ? 'စစ်ဆေးနေသည်...'
                      : 'Verifying...'
                    : activeNotice?.reason === 'expired'
                      ? lang === 'my'
                        ? 'Key အသစ်ဖြင့် သက်တမ်းတိုးမည်'
                        : 'Renew with New Key'
                      : lang === 'my'
                        ? 'License Key ဖြင့် ဖွင့်မည်'
                        : 'Activate License'}
                </button>
              </form>

              {(viberContacts.length > 0 || botLink) && (
                <div className="pt-2 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-600">
                    {activeNotice?.reason === 'expired'
                      ? lang === 'my'
                        ? 'သက်တမ်းတိုး License Key ဝယ်ယူရန် (နှိပ်တာနဲ့ တန်းပွင့်ပါမည်)'
                        : 'Renew License Directly via Viber or Telegram'
                      : lang === 'my'
                        ? 'License Key ဝယ်ယူရန် ဆက်သွယ်ပါ (နှိပ်တာနဲ့ Viber တန်းပွင့်ပါမည်)'
                        : 'Get a License Key — Tap to Chat Directly'}
                  </div>

                  {viberContacts.map((contact, idx) => (
                    <div key={`${contact.phone}-${idx}`} className="flex items-stretch gap-1.5">
                      <a
                        href={buildViberChatUrl(contact.phone)}
                        className="flex-1 min-w-0 px-3 py-2 inline-flex items-center justify-between gap-2 text-xs font-semibold bg-[#7360f2] text-white rounded-md hover:bg-[#614ee0] transition-colors"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {contact.label.trim()
                              ? contact.label.trim()
                              : lang === 'my'
                                ? `Viber ${idx + 1}`
                                : `Viber ${idx + 1}`}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                          <span>{contact.phone.trim()}</span>
                          <ExternalLink className="w-3 h-3 opacity-85" />
                        </span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyPhone(contact.phone, idx)}
                        title={lang === 'my' ? 'ဖုန်းနံပါတ်ကူးရန်' : 'Copy phone number'}
                        className="px-2.5 inline-flex items-center justify-center border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50 shrink-0"
                      >
                        {copiedIdx === idx ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}

                  {botLink && (
                    <a
                      href={botLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full h-10 inline-flex items-center justify-center gap-2 text-xs font-medium border border-slate-300 rounded-md text-slate-800 hover:bg-slate-50 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4 text-sky-600" />
                      {activeNotice?.reason === 'expired'
                        ? lang === 'my'
                          ? 'Telegram မှ သက်တမ်းတိုး Key ဝယ်ယူရန်'
                          : 'Renew License on Telegram'
                        : lang === 'my'
                          ? 'Telegram Bot မှ License Key ဝယ်ယူရန်'
                          : 'Get a License Key on Telegram'}
                    </a>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                <Laptop className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  {lang === 'my' ? 'လက်ရှိ Device' : 'This Device'}:{' '}
                  <strong className="font-mono text-slate-700">{deviceLabel}</strong>
                </span>
              </div>
            </div>

            <div className="pt-5 mt-6 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  {lang === 'my' ? 'Admin ဖြစ်ပါက:' : 'System Administrator?'}
                </span>
                <button
                  type="button"
                  onClick={onAdminSignIn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {lang === 'my' ? 'Admin Google Login' : 'Admin Sign In'}
                </button>
              </div>
              {adminAuthError === 'unauthorized-domain' && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 space-y-1.5">
                  <div className="font-bold">
                    {lang === 'my'
                      ? `Firebase Console -> Authorized domains တွင် "${window.location.hostname}" ကို ထည့်ပေးပါ`
                      : `Add "${window.location.hostname}" to Firebase Console -> Authorized domains`}
                  </div>
                  <a
                    href="https://console.firebase.google.com/project/intense-nova-1mbw7/authentication/settings"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-amber-800 underline font-semibold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {lang === 'my' ? 'Firebase Console ဖွင့်ရန်' : 'Open Firebase Console'}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
