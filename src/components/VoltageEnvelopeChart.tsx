import React from 'react';
import { Inverter, Language, MpptEvaluation } from '../types/solar';
import { t } from '../i18n/translations';

interface VoltageEnvelopeChartProps {
  inverter: Inverter;
  effectiveMaxDcVoltageV: number;
  activeEval: MpptEvaluation | null;
  lang: Language;
}

export const VoltageEnvelopeChart: React.FC<VoltageEnvelopeChartProps> = ({
  inverter,
  effectiveMaxDcVoltageV,
  activeEval,
  lang,
}) => {
  const labels = t(lang);
  const maxScaleV = Math.max(
    inverter.maxDcVoltageV * 1.12,
    activeEval ? activeEval.vocColdV * 1.06 : 0,
    100
  );

  const toPct = (v: number) => Math.max(0, Math.min(100, (v / maxScaleV) * 100));

  const startPct = toPct(inverter.startVoltageV);
  const mpptMinPct = toPct(inverter.mpptMinV);
  const mpptMaxPct = toPct(inverter.mpptMaxV);
  const safeMaxPct = toPct(effectiveMaxDcVoltageV);
  const absMaxPct = toPct(inverter.maxDcVoltageV);

  const hasString = activeEval && activeEval.stringsCount > 0 && activeEval.panelsPerString > 0;
  const hotVmpPct = hasString ? toPct(activeEval.vmpHotV) : 0;
  const stcVmpPct = hasString ? toPct(activeEval.vmpStcV) : 0;
  const coldVocPct = hasString ? toPct(activeEval.vocColdV) : 0;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {labels.voltageEnvelopeTitle}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {hasString
              ? (() => {
                  const activeList = activeEval.stringPanels.filter((n) => n > 0);
                  const breakdown =
                    activeList.length > 1 && new Set(activeList).size > 1
                      ? activeList.map((n, i) => `${i + 1}S:${n}`).join(' + ') + ' panels'
                      : `${activeEval.panelsPerString} panels in series`;
                  return `MPPT ${activeEval.mpptIndex}: ${breakdown} · Hot Vmp ${activeEval.vmpHotV.toFixed(0)}V to Cold Voc ${activeEval.vocColdV.toFixed(0)}V`;
                })()
              : lang === 'my'
                ? 'MPPT တစ်ခုကို ရွေးချယ်ပြီး ဗို့အား အခြေအနေကို ကြည့်ရှုပါ။'
                : 'Configure an active MPPT channel below to inspect its thermal voltage span.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
          <span>
            {lang === 'my' ? 'MPPT အတွင်း' : 'MPPT Window'}:{' '}
            <strong className="font-mono text-slate-900">
              {inverter.mpptMinV}–{inverter.mpptMaxV}V
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>
            {lang === 'my' ? 'အမြင့်ဆုံး DC ခံနိုင်ရည်' : 'Max DC Limit'}:{' '}
            <strong className="font-mono text-red-700">
              {effectiveMaxDcVoltageV.toFixed(0)}V
            </strong>
          </span>
        </div>
      </div>

      <div className="relative pt-7 pb-9 select-none">
        {/* Background track */}
        <div className="relative h-9 w-full bg-slate-100 rounded border border-slate-200 overflow-hidden">
          {/* Sub-MPPT region */}
          <div
            className="absolute inset-y-0 left-0 bg-slate-200/70"
            style={{ width: `${mpptMinPct}%` }}
          />

          {/* Optimal MPPT tracking zone */}
          <div
            className="absolute inset-y-0 bg-emerald-50 border-x border-emerald-300"
            style={{
              left: `${mpptMinPct}%`,
              width: `${Math.max(0, mpptMaxPct - mpptMinPct)}%`,
            }}
          />

          {/* Above MPPT Max but below Max DC Voltage */}
          {safeMaxPct > mpptMaxPct && (
            <div
              className="absolute inset-y-0 bg-amber-50/90"
              style={{
                left: `${mpptMaxPct}%`,
                width: `${safeMaxPct - mpptMaxPct}%`,
              }}
            />
          )}

          {/* Overvoltage danger zone */}
          <div
            className="absolute inset-y-0 right-0 bg-red-100/80 border-l-2 border-red-600"
            style={{ left: `${absMaxPct}%` }}
          />

          {/* Safety margin band if vocSafetyMarginPct > 0 */}
          {safeMaxPct < absMaxPct && (
            <div
              className="absolute inset-y-0 bg-amber-200/60 border-l border-dashed border-amber-700"
              style={{
                left: `${safeMaxPct}%`,
                width: `${absMaxPct - safeMaxPct}%`,
              }}
            />
          )}

          {/* Startup marker line */}
          <div
            className="absolute inset-y-0 border-l border-dashed border-slate-400"
            style={{ left: `${startPct}%` }}
          />

          {/* Active String Envelope Bar (Hot Vmp -> Cold Voc) */}
          {hasString && (
            <>
              <div
                className={`absolute top-2 bottom-2 rounded-sm transition-all duration-150 ${
                  activeEval.severity === 'danger'
                    ? 'bg-red-600/85 border border-red-800'
                    : activeEval.severity === 'warning'
                      ? 'bg-amber-500/85 border border-amber-700'
                      : 'bg-slate-900/90 border border-slate-950'
                }`}
                style={{
                  left: `${hotVmpPct}%`,
                  width: `${Math.max(1.5, coldVocPct - hotVmpPct)}%`,
                }}
              />
              {/* STC Vmp tick inside active bar */}
              <div
                className="absolute top-1 bottom-1 w-0.5 bg-amber-300"
                style={{ left: `${stcVmpPct}%` }}
                title={`STC Vmp: ${activeEval.vmpStcV.toFixed(1)}V`}
              />
            </>
          )}
        </div>

        {/* Top labels for Active String */}
        {hasString && (
          <div className="relative h-5 -mt-14 mb-9 pointer-events-none">
            <div
              className="absolute top-0 -translate-x-1/2 text-[10px] sm:text-[11px] font-mono font-medium text-slate-700 whitespace-nowrap"
              style={{ left: `${Math.max(14, Math.min(82, hotVmpPct))}%` }}
            >
              Hot Vmp {activeEval.vmpHotV.toFixed(0)}V
            </div>
            <div
              className="absolute top-0 -translate-x-1/2 text-[10px] sm:text-[11px] font-mono font-semibold whitespace-nowrap"
              style={{
                left: `${Math.max(22, Math.min(86, coldVocPct))}%`,
                color:
                  activeEval.vocColdV > effectiveMaxDcVoltageV ? '#b91c1c' : '#0f172a',
              }}
            >
              Cold Voc {activeEval.vocColdV.toFixed(0)}V
            </div>
          </div>
        )}

        {/* Bottom Axis Threshold Ticks */}
        <div className="relative h-6 mt-2 text-[10px] sm:text-[11px] font-mono text-slate-500">
          <span className="absolute left-0">0V</span>
          <span
            className="absolute -translate-x-1/2 text-slate-600 whitespace-nowrap"
            style={{ left: `${Math.max(15, Math.min(80, mpptMinPct))}%` }}
          >
            Min {inverter.mpptMinV}V
          </span>
          <span
            className="hidden sm:inline absolute -translate-x-1/2 text-slate-600 whitespace-nowrap"
            style={{ left: `${Math.max(20, Math.min(82, mpptMaxPct))}%` }}
          >
            MPPT {inverter.mpptMaxV}V
          </span>
          <span
            className="absolute right-0 sm:right-auto sm:-translate-x-1/2 text-red-700 font-semibold whitespace-nowrap"
            style={{ left: undefined }}
          >
            <span className="sm:hidden">Max {inverter.maxDcVoltageV}V</span>
          </span>
          <span
            className="hidden sm:inline absolute -translate-x-1/2 text-red-700 font-semibold whitespace-nowrap"
            style={{ left: `${Math.min(93, absMaxPct)}%` }}
          >
            Max {inverter.maxDcVoltageV}V
          </span>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3 border-t border-slate-100 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-xs bg-emerald-50 border border-emerald-300 inline-block" />
          {lang === 'my' ? 'MPPT စွမ်းဆောင်ရည် အကောင်းဆုံးဇုန်' : 'Optimal MPPT Tracking Zone'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-xs bg-slate-900 inline-block" />
          {lang === 'my' ? 'String ဗို့အား အပြောင်းအလဲ (ပူ Vmp ↔ အေး Voc)' : 'String Span (Hot Vmp to Cold Voc)'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-xs bg-red-100 border border-red-500 inline-block" />
          {lang === 'my' ? 'Inverter Overvoltage အန္တရာယ်ဇုန်' : 'Overvoltage Danger Zone'}
        </span>
      </div>
    </div>
  );
};
