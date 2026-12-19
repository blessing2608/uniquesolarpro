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
  Moon,
  PhoneCall,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { pickLang } from '../i18n/translations';
import {
  ActivatedLicense,
  Language,
  LicenseLockNotice,
  SiteBranding,
} from '../types/solar';
import { parseLicenseInput, verifyLicenseUniversal } from '../services/licenseVerifier';
import { getDeviceLabel, getOrCreateDeviceId } from '../utils/device';
import { buildViberChatUrl } from '../utils/viber';
import solarArrayHeroImg from '../assets/images/solar_array_hero_1796565359671.jpg';

interface LicenseGateProps {
  lang: Language;
  theme: 'light' | 'dark';
  branding: SiteBranding;
  brandingLoaded?: boolean;
  lockNotice?: LicenseLockNotice | null;
  adminAuthError?: string | null;
  onActivateLicense: (lic: ActivatedLicense) => void;
  onAdminSignIn: () => Promise<void>;
  onChangeLang: (lang: Language) => void;
  onToggleTheme: () => void;
}

export const LicenseGate: React.FC<LicenseGateProps> = ({
  lang,
  theme,
  branding,
  brandingLoaded = false,
  lockNotice,
  adminAuthError,
  onActivateLicense,
  onAdminSignIn,
  onChangeLang,
  onToggleTheme,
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
    const extracted = parseLicenseInput(rawKey);
    const cleanedKeyCode = extracted.keyCode;
    const effectiveSig = sigOverride || extracted.proofSig;
    if (!cleanedKeyCode) return;

    setLoading(true);
    setError(null);
    setErrorReason(null);

    try {
      const data = await verifyLicenseUniversal({
        licenseKey: cleanedKeyCode,
        proofSig: effectiveSig,
        deviceId,
        deviceLabel,
        branding,
        strictDeviceCheck: true,
      });

      if (!data.valid || !data.keyId) {
        setErrorReason(data.reason || 'invalid');
        if (data.reason === 'expired') {
          setError(
            pickLang(
              lang,
              data.error || 'This license key has expired. Please renew to continue.',
              `ဤ License Key သည် သက်တမ်းကုန်ဆုံးသွားပါပြီ (${data.expiresAtIso?.slice(0, 10) || ''})။ ဆက်လက်အသုံးပြုရန် သက်တမ်းတိုး Key အသစ်ထည့်ပါ။`,
              `此授权密钥已于 ${data.expiresAtIso?.slice(0, 10) || ''} 过期，请续费并输入新密钥。`
            )
          );
        } else if (data.reason === 'device_limit') {
          const boundInfo =
            data.boundDeviceLabels && data.boundDeviceLabels.length > 0
              ? ` (${data.boundDeviceLabels.join(', ')})`
              : '';
          setError(
            pickLang(
              lang,
              data.error ||
                `This license key / link is already bound to another device${boundInfo}. Maximum device limit (${data.maxDevices || 1}) reached.`,
              `ဤ License Key / Link ကို အခြား Device${boundInfo} တွင် ဝင်ရောက်အသုံးပြုပြီး ဖြစ်ပါသည်။ ခွင့်ပြုထားသော (${data.maxDevices || 1} Device) ပြည့်သွားပြီဖြစ်၍ နောက်ထပ် Device ဖြင့် ဝင်၍မရပါ။ Admin ထံ Device Reset တောင်းဆိုပါ။`,
              `此授权密钥/链接已绑定到其他设备${boundInfo}，已达到最大设备数上限（${data.maxDevices || 1} 台），无法在新设备上使用。请联系管理员重置设备绑定。`
            )
          );
        } else if (data.reason === 'revoked') {
          setError(
            pickLang(
              lang,
              'This license key has been revoked by the administrator.',
              'ဤ License Key ကို Admin မှ ပိတ်သိမ်းထားပါသည်။',
              '此授权密钥已被管理员吊销。'
            )
          );
        } else if (data.reason === 'unverified_offline') {
          const hasAnyProof = Boolean(effectiveSig);
          setError(
            pickLang(
              lang,
              hasAnyProof
                ? 'Unable to verify this signed key/link. Check your internet connection or ask Admin to generate a fresh key from Telegram Bot.'
                : 'This short key has not been synced to Cloud yet. Please paste the full Instant Key (with .sig), tap the Telegram "1-Click Open" link, or ask Admin to open Admin & Bot to sync.',
              hasAnyProof
                ? 'ဤ Key / Link ကို စစ်ဆေး၍ မရပါ။ အင်တာနက်စစ်ဆေးပါ (သို့) Telegram Bot မှ Key အသစ်ပြန်ထုတ်ပေးရန် Admin ထံ ဆက်သွယ်ပါ။'
                : 'ဤ Key အတိုကို Cloud ထဲသို့ Sync မလုပ်ရသေးပါ။ Telegram Bot မှ "1-Click Open" Link ကို တိုက်ရိုက်နှိပ်ဖွင့်ပါ၊ Key အပြည့်အစုံ (အစက်နောက်က စာသားအပါ) ကူးထည့်ပါ (သို့) Admin မှ Admin & Bot ဖွင့်၍ Sync လုပ်ပေးပါ။',
              hasAnyProof
                ? '无法验证此签名密钥或链接：请检查网络连接，或联系管理员在 Telegram 机器人重新生成密钥。'
                : '此短密钥尚未同步至云端：请粘贴完整即时密钥（包含小数点后的签名）、直接点击 Telegram 机器人的“一键激活”链接，或联系管理员在后台同步。'
            )
          );
        } else {
          setError(
            data.error ||
              pickLang(
                lang,
                'Invalid license key.',
                'License Key မှားယွင်းနေပါသည်။',
                '授权密钥无效，请核对后重试。'
              )
          );
        }
        return;
      }

      onActivateLicense({
        licenseKey: cleanedKeyCode,
        keyId: data.keyId,
        planName: data.planName || 'Pro License',
        maxDevices: data.maxDevices || 1,
        expiresAtIso: data.expiresAtIso || '',
        activatedAtIso: new Date().toISOString(),
        proofSig: effectiveSig,
      });
    } catch {
      setError(
        pickLang(
          lang,
          'Unable to verify license key.',
          'License Key စစ်ဆေး၍ မရပါ။ အင်တာနက်ချိတ်ဆက်မှုကို စစ်ဆေးပါ။',
          '无法验证授权密钥，请检查网络连接。'
        )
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
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-white flex flex-col">
      <div className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {branding.logoDataUrl ? (
            <img
              src={branding.logoDataUrl}
              alt={branding.brandName}
              referrerPolicy="no-referrer"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-md object-contain bg-white p-0.5 border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-md bg-amber-500 flex items-center justify-center text-slate-950 shrink-0">
              <Sun className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          )}
          <span className="font-display text-base sm:text-lg font-bold tracking-tight truncate text-slate-900 dark:text-white">
            {branding.brandName || 'Unique Solar Design'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors shrink-0"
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

          <div className="inline-flex items-center p-0.5 bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                lang === 'en'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('my')}
              className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                lang === 'my'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              မြန်မာ
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('zh')}
              className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                lang === 'zh'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              中文
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center px-3 sm:px-6 py-4 sm:py-8">
        <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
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
                {pickLang(
                  lang,
                  'Professional PV Engineering Suite',
                  'Paid Solar Engineering Software',
                  '专业光伏组串工程设计软件'
                )}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white text-balance">
                {branding.brandName || 'Unique Solar Design'}
              </h1>
              <p className="text-xs text-slate-200 leading-relaxed">
                {pickLang(
                  lang,
                  'Activate your license key to unlock real-time cloud module catalogs, thermal string sizing, and MPPT array validation.',
                  'ရာသီဥတု ပူ/အေး အခြေအနေအလိုက် Safe String Size တွက်ချက်ခြင်း နှင့် Cloud Database စနစ်ကို အသုံးပြုရန် License Key ထည့်သွင်းပါ။',
                  '请输入授权密钥以解锁云端组件逆变器数据库、温度修正组串计算及 MPPT 安全校核功能。'
                )}
              </p>
            </div>
          </div>

          {/* License Activation / Renewal Form */}
          <div className="md:col-span-7 lg:col-span-6 p-5 sm:p-6 lg:p-8 flex flex-col justify-between bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
            <div className="space-y-5">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 text-xs font-semibold">
                <Lock className="w-4 h-4" />
                <span>
                  {activeNotice?.reason === 'expired'
                    ? pickLang(
                        lang,
                        'License Expired — Renewal Required',
                        'သက်တမ်းကုန်ဆုံးသွားပါပြီ — သက်တမ်းတိုးပါ',
                        '授权已过期 — 请续费激活'
                      )
                    : pickLang(lang, 'License Activation', 'License Key အသက်သွင်းရန်', '软件授权激活')}
                </span>
              </div>

              {activeNotice && (
                <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">
                      {activeNotice.reason === 'expired'
                        ? pickLang(
                            lang,
                            'Subscription Expired — Please Renew',
                            'သက်တမ်းကုန်ဆုံးသွားပါပြီ (သက်တမ်းတိုးပါ)',
                            '订阅已过期 — 请续费'
                          )
                        : activeNotice.reason === 'device_limit'
                          ? pickLang(
                              lang,
                              'Device Limit Reached',
                              'Device Limit ပြည့်သွားပါပြီ',
                              '设备数量已达上限'
                            )
                          : pickLang(
                              lang,
                              'Activation Error',
                              'အသုံးပြုခွင့် ငြင်းပယ်ခံရသည်',
                              '激活失败'
                            )}
                    </div>
                    <p>{activeNotice.message}</p>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {pickLang(
                      lang,
                      'Enter License Key (USD-...)',
                      'Telegram Bot မှ ရရှိသော License Key ထည့်ပါ',
                      '请输入授权密钥 (USD-...)'
                    )}
                  </span>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={keyInput}
                      onChange={(e) => {
                        setKeyInput(e.target.value);
                        setProofSig(undefined);
                      }}
                      placeholder="USD-PRO30D-20270106-D1-..."
                      spellCheck={false}
                      autoComplete="off"
                      className="w-full h-11 pl-9 pr-3 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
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
                    ? pickLang(lang, 'Verifying...', 'စစ်ဆေးနေသည်...', '正在验证...')
                    : activeNotice?.reason === 'expired'
                      ? pickLang(
                          lang,
                          'Renew with New Key',
                          'Key အသစ်ဖြင့် သက်တမ်းတိုးမည်',
                          '使用新密钥续费激活'
                        )
                      : pickLang(lang, 'Activate License', 'License Key ဖြင့် ဖွင့်မည်', '立即激活')}
                </button>
              </form>

              {(viberContacts.length > 0 || botLink) && (
                <div className="pt-2 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {activeNotice?.reason === 'expired'
                      ? pickLang(
                          lang,
                          'Renew License Directly via Viber or Telegram',
                          'သက်တမ်းတိုး License Key ဝယ်ယူရန် (နှိပ်တာနဲ့ တန်းပွင့်ပါမည်)',
                          '通过 Viber 或 Telegram 联系续费购买'
                        )
                      : pickLang(
                          lang,
                          'Get a License Key — Tap to Chat Directly',
                          'License Key ဝယ်ယူရန် ဆက်သွယ်ပါ (နှိပ်တာနဲ့ Viber တန်းပွင့်ပါမည်)',
                          '购买授权密钥 — 点击直接联系客服'
                        )}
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
                        title={pickLang(lang, 'Copy phone number', 'ဖုန်းနံပါတ်ကူးရန်', '复制电话号码')}
                        className="px-2.5 inline-flex items-center justify-center border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shrink-0"
                      >
                        {copiedIdx === idx ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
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
                      className="w-full h-10 inline-flex items-center justify-center gap-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      {activeNotice?.reason === 'expired'
                        ? pickLang(
                            lang,
                            'Renew License on Telegram',
                            'Telegram မှ သက်တမ်းတိုး Key ဝယ်ယူရန်',
                            '通过 Telegram 购买续费密钥'
                          )
                        : pickLang(
                            lang,
                            'Get a License Key on Telegram',
                            'Telegram Bot မှ License Key ဝယ်ယူရန်',
                            '通过 Telegram 机器人获取密钥'
                          )}
                    </a>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                <Laptop className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                <span className="truncate">
                  {pickLang(lang, 'This Device', 'လက်ရှိ Device', '当前设备')}:{' '}
                  <strong className="font-mono text-slate-700 dark:text-slate-200">{deviceLabel}</strong>
                </span>
              </div>
            </div>

            <div className="pt-5 mt-6 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {pickLang(lang, 'System Administrator?', 'Admin ဖြစ်ပါက:', '系统管理员？')}
                </span>
                <button
                  type="button"
                  onClick={onAdminSignIn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {pickLang(lang, 'Admin Sign In', 'Admin Google Login', '管理员登录')}
                </button>
              </div>
              {adminAuthError === 'unauthorized-domain' && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 text-[11px] text-amber-950 dark:text-amber-200 space-y-1.5">
                  <div className="font-bold">
                    {pickLang(
                      lang,
                      `Add "${window.location.hostname}" to Firebase Console -> Authorized domains`,
                      `Firebase Console -> Authorized domains တွင် "${window.location.hostname}" ကို ထည့်ပေးပါ`,
                      `请将 "${window.location.hostname}" 添加至 Firebase Console -> Authorized domains`
                    )}
                  </div>
                  <a
                    href="https://console.firebase.google.com/project/intense-nova-1mbw7/authentication/settings"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 underline font-semibold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {pickLang(lang, 'Open Firebase Console', 'Firebase Console ဖွင့်ရန်', '打开 Firebase Console')}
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
