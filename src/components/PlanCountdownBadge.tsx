import React, { useEffect, useRef, useState } from 'react';
import { Clock, KeyRound } from 'lucide-react';
import { pickLang } from '../i18n/translations';
import { ActivatedLicense, Language } from '../types/solar';

interface PlanCountdownBadgeProps {
  license: ActivatedLicense;
  lang: Language;
  onExpired?: () => void;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export const PlanCountdownBadge: React.FC<PlanCountdownBadgeProps> = ({
  license,
  lang,
  onExpired,
}) => {
  const isLifetime = !license.expiresAtIso || license.expiresAtIso.startsWith('2099');
  const expiryMs = isLifetime ? Infinity : Date.parse(license.expiresAtIso);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const firedExpiredRef = useRef(false);

  useEffect(() => {
    firedExpiredRef.current = false;
    setNowMs(Date.now());
  }, [license.keyId, license.expiresAtIso]);

  useEffect(() => {
    if (isLifetime || Number.isNaN(expiryMs)) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= expiryMs && !firedExpiredRef.current) {
        firedExpiredRef.current = true;
        onExpired?.();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isLifetime, expiryMs, onExpired]);

  if (isLifetime || Number.isNaN(expiryMs)) {
    return (
      <div
        className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-200 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 text-[11px] sm:text-xs font-medium tabular-nums max-w-full"
        title={`${license.planName} · Lifetime · ${license.maxDevices || 1} Device(s)`}
      >
        <KeyRound className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span className="font-semibold">{license.planName}</span>
        <span className="text-emerald-400 dark:text-emerald-500">·</span>
        <span>
          {pickLang(lang, 'Lifetime', 'Lifetime (သက်တမ်းအကန့်အသတ်မရှိ)', '永久授权 (不限期)')}
        </span>
        <span className="text-emerald-400 dark:text-emerald-500">·</span>
        <span>{license.maxDevices || 1} Dev</span>
      </div>
    );
  }

  const remainingMs = Math.max(0, expiryMs - nowMs);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const isCritical = remainingMs <= 86_400_000; // <= 1 day
  const isExpiringSoon = remainingMs <= 7 * 86_400_000; // <= 7 days

  const toneClass = isCritical
    ? 'border-red-300 dark:border-red-700/70 bg-red-50 dark:bg-red-950/60 text-red-900 dark:text-red-200'
    : isExpiringSoon
      ? 'border-orange-300 dark:border-orange-700/70 bg-orange-50 dark:bg-orange-950/60 text-orange-900 dark:text-orange-200'
      : 'border-amber-200 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200';

  const iconClass = isCritical
    ? 'text-red-600 dark:text-red-400'
    : isExpiringSoon
      ? 'text-orange-600 dark:text-orange-400'
      : 'text-amber-700 dark:text-amber-400';

  const expiryDateText = license.expiresAtIso.slice(0, 10);
  const countdownText =
    lang === 'my'
      ? days > 0
        ? `${days}ရက် ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
        : `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
      : lang === 'zh'
        ? days > 0
          ? `${days}天 ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
          : `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
        : days > 0
          ? `${days}d ${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`
          : `${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`;

  const exactExpiryLocal = new Date(expiryMs).toLocaleString();

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2.5 py-1 rounded-md border text-[11px] sm:text-xs font-medium tabular-nums max-w-full ${toneClass}`}
      title={`${license.planName} · ${pickLang(lang, 'Expires', 'ကုန်ဆုံးမည့်အချိန်', '到期时间')}: ${exactExpiryLocal} · ${license.maxDevices || 1} Device(s)`}
    >
      <span className="inline-flex items-center gap-1 font-semibold">
        <KeyRound className={`w-3.5 h-3.5 shrink-0 ${iconClass}`} />
        <span>{license.planName}</span>
      </span>

      <span className="hidden sm:inline opacity-45">·</span>
      <span className="hidden sm:inline">
        {pickLang(lang, `Exp ${expiryDateText}`, `ကုန်ဆုံးရက် ${expiryDateText}`, `到期 ${expiryDateText}`)}
      </span>

      <span className="opacity-45">·</span>
      <span className="inline-flex items-center gap-1 font-mono font-semibold">
        <Clock className={`w-3 h-3 shrink-0 ${iconClass}`} />
        <span>
          {pickLang(lang, `${countdownText} left`, `ကျန် ${countdownText}`, `剩余 ${countdownText}`)}
        </span>
      </span>

      <span className="hidden md:inline opacity-45">·</span>
      <span className="hidden md:inline">{license.maxDevices || 1} Dev</span>
    </div>
  );
};

interface LicenseCountdownTagProps {
  expiresAtIso: string;
  status: 'active' | 'revoked';
  lang: Language;
}

export const LicenseCountdownTag: React.FC<LicenseCountdownTagProps> = ({
  expiresAtIso,
  status,
  lang,
}) => {
  const isLifetime = !expiresAtIso || expiresAtIso.startsWith('2099');
  const expiryMs = isLifetime ? Infinity : Date.parse(expiresAtIso);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
  }, [expiresAtIso]);

  useEffect(() => {
    if (isLifetime || Number.isNaN(expiryMs) || status === 'revoked') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isLifetime, expiryMs, status]);

  if (status === 'revoked') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-mono text-[11px] font-medium">
        {pickLang(lang, 'Revoked', 'ပိတ်သိမ်းထားသည်', '已吊销')}
      </span>
    );
  }

  if (isLifetime || Number.isNaN(expiryMs)) {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono text-[11px] font-medium">
        <Clock className="w-3 h-3 shrink-0" />
        {pickLang(lang, 'Lifetime', 'တစ်သက်တာ (Lifetime)', '永久授权')}
      </span>
    );
  }

  const remainingMs = expiryMs - nowMs;
  if (remainingMs <= 0) {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-mono text-[11px] font-medium">
        <Clock className="w-3 h-3 shrink-0" />
        {pickLang(lang, 'Expired', 'သက်တမ်းကုန်ဆုံးပြီး', '已过期')}
      </span>
    );
  }

  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const toneClass =
    remainingMs <= 86_400_000
      ? 'border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300'
      : remainingMs <= 7 * 86_400_000
        ? 'border-orange-200 dark:border-orange-800/70 bg-orange-50 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300'
        : 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300';

  const countdownText =
    lang === 'my'
      ? days > 0
        ? `${days}ရက် ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
        : `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
      : lang === 'zh'
        ? days > 0
          ? `${days}天 ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
          : `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
        : days > 0
          ? `${days}d ${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`
          : `${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`;

  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[11px] font-semibold tabular-nums ${toneClass}`}
    >
      <Clock className="w-3 h-3 shrink-0" />
      <span>
        {pickLang(lang, `${countdownText} left`, `ကျန် ${countdownText}`, `剩余 ${countdownText}`)}
      </span>
    </span>
  );
};
