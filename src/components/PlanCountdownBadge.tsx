import React, { useEffect, useRef, useState } from 'react';
import { Clock, KeyRound } from 'lucide-react';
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
        className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-900 text-[11px] sm:text-xs font-medium tabular-nums max-w-full"
        title={`${license.planName} · Lifetime · ${license.maxDevices || 1} Device(s)`}
      >
        <KeyRound className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
        <span className="font-semibold">{license.planName}</span>
        <span className="text-emerald-400">·</span>
        <span>{lang === 'my' ? 'Lifetime (သက်တမ်းအကန့်အသတ်မရှိ)' : 'Lifetime'}</span>
        <span className="text-emerald-400">·</span>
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
    ? 'border-red-300 bg-red-50 text-red-900'
    : isExpiringSoon
      ? 'border-orange-300 bg-orange-50 text-orange-900'
      : 'border-amber-200 bg-amber-50 text-amber-900';

  const iconClass = isCritical
    ? 'text-red-600'
    : isExpiringSoon
      ? 'text-orange-600'
      : 'text-amber-700';

  const expiryDateText = license.expiresAtIso.slice(0, 10);
  const countdownText =
    lang === 'my'
      ? days > 0
        ? `${days}ရက် ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
        : `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
      : days > 0
        ? `${days}d ${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`
        : `${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`;

  const exactExpiryLocal = new Date(expiryMs).toLocaleString();

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2.5 py-1 rounded-md border text-[11px] sm:text-xs font-medium tabular-nums max-w-full ${toneClass}`}
      title={`${license.planName} · ${lang === 'my' ? 'ကုန်ဆုံးမည့်အချိန်' : 'Expires'}: ${exactExpiryLocal} · ${license.maxDevices || 1} Device(s)`}
    >
      <span className="inline-flex items-center gap-1 font-semibold">
        <KeyRound className={`w-3.5 h-3.5 shrink-0 ${iconClass}`} />
        <span>{license.planName}</span>
      </span>

      <span className="hidden sm:inline opacity-45">·</span>
      <span className="hidden sm:inline">
        {lang === 'my' ? `ကုန်ဆုံးရက် ${expiryDateText}` : `Exp ${expiryDateText}`}
      </span>

      <span className="opacity-45">·</span>
      <span className="inline-flex items-center gap-1 font-mono font-semibold">
        <Clock className={`w-3 h-3 shrink-0 ${iconClass}`} />
        <span>
          {lang === 'my' ? `ကျန် ${countdownText}` : `${countdownText} left`}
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
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 font-mono text-[11px] font-medium">
        {lang === 'my' ? 'ပိတ်သိမ်းထားသည်' : 'Revoked'}
      </span>
    );
  }

  if (isLifetime || Number.isNaN(expiryMs)) {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 font-mono text-[11px] font-medium">
        <Clock className="w-3 h-3 shrink-0" />
        {lang === 'my' ? 'တစ်သက်တာ (Lifetime)' : 'Lifetime'}
      </span>
    );
  }

  const remainingMs = expiryMs - nowMs;
  if (remainingMs <= 0) {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 font-mono text-[11px] font-medium">
        <Clock className="w-3 h-3 shrink-0" />
        {lang === 'my' ? 'သက်တမ်းကုန်ဆုံးပြီး' : 'Expired'}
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
      ? 'border-red-200 bg-red-50 text-red-800'
      : remainingMs <= 7 * 86_400_000
        ? 'border-orange-200 bg-orange-50 text-orange-800'
        : 'border-emerald-200 bg-emerald-50 text-emerald-800';

  const countdownText =
    lang === 'my'
      ? days > 0
        ? `${days}ရက် ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
        : `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
      : days > 0
        ? `${days}d ${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`
        : `${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`;

  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[11px] font-semibold tabular-nums ${toneClass}`}
    >
      <Clock className="w-3 h-3 shrink-0" />
      <span>{lang === 'my' ? `ကျန် ${countdownText}` : `${countdownText} left`}</span>
    </span>
  );
};
