import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  Zap,
  ThermometerSnowflake,
  ThermometerSun,
} from 'lucide-react';
import { CLIMATE_PRESETS } from '../data/defaults';
import { t } from '../i18n/translations';
import {
  Inverter,
  Language,
  MpptChannelConfig,
  SiteClimate,
  SolarPanel,
  StringSizingSummary,
} from '../types/solar';
import {
  formatMpptSpecList,
  getTotalInverterStrings,
  resolveChannelStringPanels,
} from '../utils/solarMath';
import { VoltageEnvelopeChart } from './VoltageEnvelopeChart';
import solarArrayHeroImg from '../assets/images/solar_array_hero_1796565359671.jpg';

interface StringSizerWorkspaceProps {
  lang: Language;
  panels: SolarPanel[];
  inverters: Inverter[];
  selectedPanelId: string;
  selectedInverterId: string;
  onSelectPanel: (id: string) => void;
  onSelectInverter: (id: string) => void;
  climate: SiteClimate;
  onChangeClimate: (next: SiteClimate) => void;
  mpptConfigs: MpptChannelConfig[];
  onChangeMpptConfigs: (next: MpptChannelConfig[]) => void;
  onAutoFillMppts: () => void;
  onClearMppts: () => void;
  summary: StringSizingSummary | null;
  onOpenPanelDb: () => void;
  onOpenInverterDb: () => void;
  onExportReport: () => void;
}

export const StringSizerWorkspace: React.FC<StringSizerWorkspaceProps> = ({
  lang,
  panels,
  inverters,
  selectedPanelId,
  selectedInverterId,
  onSelectPanel,
  onSelectInverter,
  climate,
  onChangeClimate,
  mpptConfigs,
  onChangeMpptConfigs,
  onAutoFillMppts,
  onClearMppts,
  summary,
  onOpenPanelDb,
  onOpenInverterDb,
  onExportReport,
}) => {
  const labels = t(lang);
  const [inspectedMppt, setInspectedMppt] = useState<number>(1);

  const selectedPanel = useMemo(
    () => panels.find((p) => p.id === selectedPanelId) ?? panels[0] ?? null,
    [panels, selectedPanelId]
  );

  const selectedInverter = useMemo(
    () => inverters.find((i) => i.id === selectedInverterId) ?? inverters[0] ?? null,
    [inverters, selectedInverterId]
  );

  const activeEval = useMemo(() => {
    if (!summary || summary.mpptEvaluations.length === 0) return null;
    return (
      summary.mpptEvaluations.find((e) => e.mpptIndex === inspectedMppt) ??
      summary.mpptEvaluations.find((e) => e.stringsCount > 0) ??
      summary.mpptEvaluations[0]
    );
  }, [summary, inspectedMppt]);

  const handleApplyPreset = (presetId: string) => {
    const preset = CLIMATE_PRESETS.find((p) => p.id === presetId);
    if (!preset) {
      onChangeClimate({ ...climate, presetId: 'custom' });
      return;
    }
    onChangeClimate({
      ...climate,
      presetId: preset.id,
      minAmbientTempC: preset.minAmbientTempC,
      maxAmbientTempC: preset.maxAmbientTempC,
      cellTempRiseC: preset.cellTempRiseC,
    });
  };

  const updateStringsCount = (mpptIndex: number, nextStringsCount: number) => {
    const safeStrings = Math.max(0, Math.round(nextStringsCount));
    onChangeMpptConfigs(
      mpptConfigs.map((c) => {
        if (c.mpptIndex !== mpptIndex) return c;
        const currentList = resolveChannelStringPanels(c);
        const fallbackCount =
          currentList.find((n) => n > 0) ||
          c.panelsPerString ||
          summary?.optimalPanelsPerString ||
          0;
        if (safeStrings === 0) {
          return {
            ...c,
            stringsCount: 0,
            panelsPerString: fallbackCount,
            stringPanels: [],
          };
        }
        const nextList = Array.from({ length: safeStrings }, (_, idx) =>
          currentList[idx] !== undefined ? currentList[idx] : fallbackCount
        );
        return {
          ...c,
          stringsCount: safeStrings,
          panelsPerString: nextList.find((n) => n > 0) ?? fallbackCount,
          stringPanels: nextList,
        };
      })
    );
    setInspectedMppt(mpptIndex);
  };

  const updateSingleStringPanels = (
    mpptIndex: number,
    stringIdx: number,
    nextCount: number
  ) => {
    const safePanels = Math.max(0, Math.min(40, Math.round(nextCount)));
    onChangeMpptConfigs(
      mpptConfigs.map((c) => {
        if (c.mpptIndex !== mpptIndex) return c;
        const currentList = resolveChannelStringPanels(c);
        while (currentList.length <= stringIdx) {
          currentList.push(c.panelsPerString || 0);
        }
        currentList[stringIdx] = safePanels;
        return {
          ...c,
          panelsPerString: currentList.find((n) => n > 0) ?? safePanels,
          stringPanels: currentList,
        };
      })
    );
    setInspectedMppt(mpptIndex);
  };

  const applySeriesToAllActive = (panelsCount: number) => {
    const safeCount = Math.max(0, Math.round(panelsCount));
    onChangeMpptConfigs(
      mpptConfigs.map((c) => ({
        ...c,
        panelsPerString: safeCount,
        stringPanels: Array.from({ length: Math.max(0, c.stringsCount) }, () => safeCount),
      }))
    );
  };

  if (!selectedPanel || !selectedInverter || !summary) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
        <p className="text-base font-semibold text-slate-900">
          {lang === 'my'
            ? 'Solar ချပ် သို့မဟုတ် Inverter ဒေတာ မရှိသေးပါ။'
            : 'No Solar Panel or Inverter records found in database.'}
        </p>
        <p className="text-sm text-slate-500 mt-1 mb-5">
          {lang === 'my'
            ? 'CSV ဖိုင်ထည့်သွင်းပါ သို့မဟုတ် အသစ်ထည့်ပါ။'
            : 'Add or import a Solar Panel and Inverter via CSV to begin sizing.'}
        </p>
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={onOpenPanelDb}
            className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {labels.managePanels}
          </button>
          <button
            onClick={onOpenInverterDb}
            className="px-4 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {labels.manageInverters}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Modern Solar Hero Banner & Primary KPI Strip */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="relative bg-slate-950 text-white px-4 py-5 sm:px-6 sm:py-6 overflow-hidden">
          <img
            src={solarArrayHeroImg}
            alt="Solar PV Array"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/85 to-slate-950/60" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-amber-400 mb-1">
                {labels.heroKicker}
              </p>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight text-white text-balance">
                {labels.heroTitle}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-1.5 leading-relaxed">
                {labels.heroSubtitle}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onAutoFillMppts}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
              >
                <Zap className="w-4 h-4" />
                {labels.autoFillOptimal}
              </button>
              <button
                type="button"
                onClick={onExportReport}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium border border-slate-700 bg-slate-900/80 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                {labels.exportReport}
              </button>
            </div>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 p-4 sm:p-6">
          <div>
            <div className="text-xs text-slate-500">{labels.totalPanelsOnInv}</div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
                {summary.totalPanels}
              </span>
              <span className="text-xs text-slate-500">
                {lang === 'my' ? 'ချပ်' : 'panels'}
              </span>
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-slate-500 tabular-nums">
              {labels.maxCapacityHint}: ~{summary.maxRecommendedPanelsPerInverter}{' '}
              {lang === 'my' ? 'ချပ်' : 'panels'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">{labels.totalDcPower}</div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
                {(summary.totalDcPowerW / 1000).toFixed(2)}
              </span>
              <span className="text-xs text-slate-500">kWp</span>
            </div>
            <div
              className={`mt-1 text-[11px] sm:text-xs tabular-nums ${
                summary.exceedsMaxDcPower ? 'text-amber-700 font-medium' : 'text-slate-500'
              }`}
            >
              Max DC: {(selectedInverter.maxDcPowerW / 1000).toFixed(2)} kW
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">{labels.dcAcRatio}</div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
                {summary.dcAcRatio.toFixed(2)}
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500">
                ({selectedInverter.acPowerKw} kW AC)
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.dcAcRatio >= 1.0 && summary.dcAcRatio <= 1.35
                ? lang === 'my'
                  ? 'သင့်တော်သော DC/AC အချိုး (1.0–1.35)'
                  : 'Optimal ratio (1.00–1.35)'
                : summary.dcAcRatio > 1.35
                  ? lang === 'my'
                    ? 'DC Oversize မြင့်နေပါသည်'
                    : 'High DC oversizing'
                  : lang === 'my'
                    ? 'DC Watt ထပ်တိုးနိုင်ပါသေးသည်'
                    : 'Under-paneled (< 1.00)'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">
              {lang === 'my' ? 'ဘေးကင်းရေး အခြေအနေ' : 'Site Safety Status'}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              {summary.overallSeverity === 'safe' && (
                <>
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0" />
                  <span className="text-xl font-semibold text-emerald-800">
                    {labels.statusSafe}
                  </span>
                </>
              )}
              {summary.overallSeverity === 'warning' && (
                <>
                  <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
                  <span className="text-xl font-semibold text-amber-700">
                    {labels.statusWarning}
                  </span>
                </>
              )}
              {summary.overallSeverity === 'danger' && (
                <>
                  <ShieldAlert className="w-6 h-6 text-red-600 shrink-0" />
                  <span className="text-xl font-semibold text-red-700">
                    {labels.statusDanger}
                  </span>
                </>
              )}
              {summary.overallSeverity === 'unused' && (
                <span className="text-xl font-semibold text-slate-500">
                  {labels.statusUnused}
                </span>
              )}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              {lang === 'my' ? 'Safe String' : 'Safe String'}:{' '}
              {summary.isRangeValid
                ? `${summary.recommendedMinPanels}–${summary.recommendedMaxPanels} ${
                    lang === 'my' ? 'ချပ်' : 'panels'
                  }`
                : lang === 'my'
                  ? 'မကိုက်ညီပါ'
                  : 'Incompatible'}
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Box: Max Solar Panels by Inverter Max DC Power (W) ÷ Panel Watt (W) */}
      <section className="bg-white border border-slate-200 rounded-lg px-4 py-3.5 sm:px-6 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-slate-900">
            {lang === 'my'
              ? 'Max DC Power (Watt) ÷ Solar Watt အရ Inverter တစ်လုံးတွင် အများဆုံးထည့်နိုင်သော Solar အရေအတွက်'
              : 'Max Solar Panels per Inverter (Max DC Power W ÷ Panel Pmax W)'}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {selectedInverter.maxDcPowerW.toLocaleString()} W ÷ {selectedPanel.pmaxW} W ={' '}
            {(selectedPanel.pmaxW > 0
              ? selectedInverter.maxDcPowerW / selectedPanel.pmaxW
              : 0
            ).toFixed(2)}
          </div>
        </div>
        <div className="flex items-baseline gap-2.5 shrink-0">
          <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-amber-700">
            {selectedPanel.pmaxW > 0
              ? Math.floor(selectedInverter.maxDcPowerW / selectedPanel.pmaxW)
              : 0}
          </span>
          <span className="text-xs font-medium text-slate-600">
            {lang === 'my' ? 'ချပ် (အများဆုံး)' : 'panels max'}
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            (
            {(
              (selectedPanel.pmaxW > 0
                ? Math.floor(selectedInverter.maxDcPowerW / selectedPanel.pmaxW)
                : 0) * selectedPanel.pmaxW
            ).toLocaleString()}{' '}
            W)
          </span>
        </div>
      </section>

      {/* Two-Column Equipment + Climate Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Equipment Selection */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                {labels.equipmentTitle}
              </h2>
            </div>

            {/* Solar Panel Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="panel-select"
                  className="text-xs font-medium text-slate-700"
                >
                  {labels.selectPanel}
                </label>
                <button
                  type="button"
                  onClick={onOpenPanelDb}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-800 whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5" />
                  {labels.managePanels}
                </button>
              </div>
              <select
                id="panel-select"
                value={selectedPanel.id}
                onChange={(e) => onSelectPanel(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              >
                {panels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.manufacturer} {p.model} ({p.pmaxW}W · Voc {p.vocV}V · Vmp {p.vmpV}V)
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 pt-1 text-xs tabular-nums">
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Pmax</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedPanel.pmaxW}W
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Voc STC</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedPanel.vocV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Vmp STC</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedPanel.vmpV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Imp / Isc</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedPanel.impA}/{selectedPanel.iscA}A
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Coeff Voc</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedPanel.tempCoeffVocPct}%/°C
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Coeff Vmp</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedPanel.tempCoeffVmpPct}%/°C
                  </div>
                </div>
              </div>
            </div>

            {/* Inverter Selector */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="inverter-select"
                  className="text-xs font-medium text-slate-700"
                >
                  {labels.selectInverter}
                </label>
                <button
                  type="button"
                  onClick={onOpenInverterDb}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-800 whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5" />
                  {labels.manageInverters}
                </button>
              </div>
              <select
                id="inverter-select"
                value={selectedInverter.id}
                onChange={(e) => onSelectInverter(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              >
                {inverters.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.manufacturer} {inv.model} ({inv.acPowerKw}kW · {inv.mpptCount} MPPT ·{' '}
                    {inv.mpptMinV}-{inv.mpptMaxV}V / Max {inv.maxDcVoltageV}V)
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 pt-1 text-xs tabular-nums">
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Max DC V</div>
                  <div className="font-mono font-medium text-red-700">
                    {selectedInverter.maxDcVoltageV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Start V</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedInverter.startVoltageV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">MPPT Min</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedInverter.mpptMinV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">MPPT Max</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedInverter.mpptMaxV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">MPPT · Strings</div>
                  <div className="font-mono font-medium text-slate-900">
                    {selectedInverter.stringsPerMpptList
                      ? `${selectedInverter.mpptCount} (${formatMpptSpecList(
                          selectedInverter.stringsPerMpptList,
                          selectedInverter.stringsPerMppt,
                          selectedInverter.mpptCount,
                          '+'
                        )})`
                      : `${selectedInverter.mpptCount} × ${selectedInverter.stringsPerMppt}`}{' '}
                    <span className="text-slate-500 font-normal">
                      ({getTotalInverterStrings(selectedInverter)}S)
                    </span>
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100">
                  <div className="text-slate-500">Imp / Isc</div>
                  <div className="font-mono font-medium text-slate-900 truncate" title={`${formatMpptSpecList(selectedInverter.maxImpPerMpptList, selectedInverter.maxImpPerMpptA, selectedInverter.mpptCount)} / ${formatMpptSpecList(selectedInverter.maxIscPerMpptList, selectedInverter.maxIscPerMpptA, selectedInverter.mpptCount)}A`}>
                    {formatMpptSpecList(
                      selectedInverter.maxImpPerMpptList,
                      selectedInverter.maxImpPerMpptA,
                      selectedInverter.mpptCount
                    )}
                    /
                    {formatMpptSpecList(
                      selectedInverter.maxIscPerMpptList,
                      selectedInverter.maxIscPerMpptA,
                      selectedInverter.mpptCount
                    )}
                    A
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Climate & Safe-Site Temperature Parameters */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {labels.climateTitle}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{labels.climateSubtitle}</p>
            </div>

            {/* Climate Presets */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CLIMATE_PRESETS.map((preset) => {
                const active = climate.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset.id)}
                    className={`text-left px-3 py-2 rounded-md border text-xs transition-colors ${
                      active
                        ? 'border-amber-600 bg-amber-50/70 text-slate-900 font-medium'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="truncate font-medium">
                      {lang === 'my' ? preset.nameMy : preset.nameEn}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5 tabular-nums">
                      Min {preset.minAmbientTempC}°C · Max {preset.maxAmbientTempC}°C
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Numeric Climate Controls */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div>
                <label
                  htmlFor="min-temp"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {labels.minAmbient}
                </label>
                <input
                  id="min-temp"
                  type="number"
                  min={-40}
                  max={35}
                  step={1}
                  value={climate.minAmbientTempC}
                  onChange={(e) =>
                    onChangeClimate({
                      ...climate,
                      presetId: 'custom',
                      minAmbientTempC: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label
                  htmlFor="max-temp"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {labels.maxAmbient}
                </label>
                <input
                  id="max-temp"
                  type="number"
                  min={15}
                  max={60}
                  step={1}
                  value={climate.maxAmbientTempC}
                  onChange={(e) =>
                    onChangeClimate({
                      ...climate,
                      presetId: 'custom',
                      maxAmbientTempC: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label
                  htmlFor="cell-rise"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {labels.mountingType}
                </label>
                <select
                  id="cell-rise"
                  value={climate.cellTempRiseC}
                  onChange={(e) =>
                    onChangeClimate({
                      ...climate,
                      presetId: 'custom',
                      cellTempRiseC: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-2 text-xs font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:border-amber-600"
                >
                  <option value={20}>+20°C (Open Ground)</option>
                  <option value={25}>+25°C (Elevated Roof)</option>
                  <option value={30}>+30°C (Flush Roof)</option>
                  <option value={35}>+35°C (Tight / BIPV)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="voc-margin"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  {labels.vocMargin}
                </label>
                <input
                  id="voc-margin"
                  type="number"
                  min={0}
                  max={15}
                  step={0.5}
                  value={climate.vocSafetyMarginPct}
                  onChange={(e) =>
                    onChangeClimate({
                      ...climate,
                      vocSafetyMarginPct: Math.max(0, Math.min(15, Number(e.target.value))),
                    })
                  }
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
                />
              </div>
            </div>

            {/* Live Thermal Derating Output */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
              <div className="flex items-start gap-2.5">
                <ThermometerSnowflake className="w-4 h-4 text-sky-700 mt-0.5 shrink-0" />
                <div>
                  <div className="text-slate-500">
                    {lang === 'my'
                      ? `အအေးဆုံးချိန် (${summary.tCellColdC}°C) Voc / ချပ်`
                      : `Cold Voc @ ${summary.tCellColdC}°C (per panel)`}
                  </div>
                  <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                    {summary.panelVocColdV.toFixed(2)} V{' '}
                    <span className="text-slate-500 font-normal">
                      (STC {selectedPanel.vocV}V →{' '}
                      {summary.panelVocColdV >= selectedPanel.vocV ? '+' : ''}
                      {((summary.panelVocColdV / selectedPanel.vocV - 1) * 100).toFixed(1)}%)
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <ThermometerSun className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-slate-500">
                    {lang === 'my'
                      ? `အပူဆုံး Cell (${summary.tCellHotC}°C) Vmp / ချပ်`
                      : `Hot Vmp @ ${summary.tCellHotC}°C cell (per panel)`}
                  </div>
                  <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                    {summary.panelVmpHotV.toFixed(2)} V{' '}
                    <span className="text-slate-500 font-normal">
                      (STC {selectedPanel.vmpV}V →{' '}
                      {((summary.panelVmpHotV / selectedPanel.vmpV - 1) * 100).toFixed(1)}%)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Section 3: Calculated Safe String Limits Strip */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-base font-semibold text-slate-900">{labels.safeRangeTitle}</h2>
          {summary.optimalPanelsPerString > 0 && (
            <button
              type="button"
              onClick={() => applySeriesToAllActive(summary.optimalPanelsPerString)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'my'
                ? `MPPT အားလုံးတွင် ${summary.optimalPanelsPerString} ချပ်ထားမည်`
                : `Set All Strings to ${summary.optimalPanelsPerString} Panels`}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          <div className="pt-2 sm:pt-0">
            <div className="text-xs text-slate-500">{labels.minSeriesLabel}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {summary.recommendedMinPanels}{' '}
              <span className="text-xs font-sans font-normal text-slate-500">
                {lang === 'my' ? 'ချပ်' : 'panels'}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {lang === 'my' ? 'Hot Vmp' : 'Hot Vmp'}:{' '}
              {(summary.recommendedMinPanels * summary.panelVmpHotV).toFixed(0)}V ≥{' '}
              {selectedInverter.mpptMinV}V
            </div>
          </div>

          <div className="pt-2 sm:pt-0 sm:pl-4">
            <div className="text-xs text-amber-700 font-medium">
              {labels.optimalSeriesLabel}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
              {summary.optimalPanelsPerString}{' '}
              <span className="text-xs font-sans font-normal text-slate-500">
                {lang === 'my' ? 'ချပ်' : 'panels'}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {lang === 'my' ? 'Target Nominal' : 'Near Nominal'}{' '}
              {selectedInverter.nominalDcVoltageV}V
            </div>
          </div>

          <div className="pt-2 sm:pt-0 sm:pl-4">
            <div className="text-xs text-slate-500">{labels.maxMpptLabel}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {summary.recommendedMaxPanels}{' '}
              <span className="text-xs font-sans font-normal text-slate-500">
                {lang === 'my' ? 'ချပ်' : 'panels'}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {lang === 'my' ? 'MPPT Max' : 'MPPT Max'}: ≤ {selectedInverter.mpptMaxV}V
            </div>
          </div>

          <div className="pt-2 sm:pt-0 sm:pl-4">
            <div className="text-xs text-slate-500">{labels.maxVocLabel}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">
              {summary.maxPanelsByVoc}{' '}
              <span className="text-xs font-sans font-normal text-slate-500">
                {lang === 'my' ? 'ချပ်' : 'panels'}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {lang === 'my' ? 'Cold Voc' : 'Cold Voc'}:{' '}
              {(summary.maxPanelsByVoc * summary.panelVocColdV).toFixed(0)}V ≤{' '}
              {summary.effectiveMaxDcVoltageV.toFixed(0)}V
            </div>
          </div>
        </div>
      </section>

      {/* Visual Voltage Envelope */}
      <VoltageEnvelopeChart
        inverter={selectedInverter}
        effectiveMaxDcVoltageV={summary.effectiveMaxDcVoltageV}
        activeEval={activeEval}
        lang={lang}
      />

      {/* Section 4: Per-MPPT String Allocation */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {labels.mpptBuilderTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{labels.mpptBuilderSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onAutoFillMppts}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {labels.autoFillOptimal}
            </button>
            <button
              type="button"
              onClick={onClearMppts}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {labels.clearMppts}
            </button>
          </div>
        </div>

        {/* Phone & Tablet Portrait Card Layout */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 lg:hidden">
          {summary.mpptEvaluations.map((ev) => {
            const cfg = mpptConfigs.find((c) => c.mpptIndex === ev.mpptIndex);
            const isInspected = activeEval?.mpptIndex === ev.mpptIndex;

            return (
              <div
                key={`card-${ev.mpptIndex}`}
                onClick={() => setInspectedMppt(ev.mpptIndex)}
                className={`rounded-lg border p-4 space-y-3 transition-colors ${
                  isInspected
                    ? 'border-amber-500 bg-amber-50/35'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono font-bold text-sm text-slate-900">
                      MPPT {ev.mpptIndex}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      Max {ev.maxStringsLimit}S · {ev.maxImpLimitA}/{ev.maxIscLimitA}A
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      ev.severity === 'danger'
                        ? 'text-red-700'
                        : ev.severity === 'warning'
                          ? 'text-amber-700'
                          : ev.severity === 'safe'
                            ? 'text-emerald-800'
                            : 'text-slate-400'
                    }`}
                  >
                    {ev.severity === 'safe'
                      ? labels.statusSafe
                      : ev.severity === 'warning'
                        ? labels.statusWarning
                        : ev.severity === 'danger'
                          ? labels.statusDanger
                          : labels.statusUnused}
                  </span>
                </div>

                {/* Controls Row */}
                {(() => {
                  const stringList = cfg ? resolveChannelStringPanels(cfg) : [];
                  return (
                    <div
                      className="space-y-3 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-slate-500">{labels.strings}</div>
                        <div className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden bg-white">
                          {Array.from({ length: ev.maxStringsLimit + 1 }, (_, s) => s).map(
                            (sVal) => (
                              <button
                                key={sVal}
                                type="button"
                                onClick={() => updateStringsCount(ev.mpptIndex, sVal)}
                                className={`px-2.5 py-1.5 text-xs font-mono tabular-nums transition-colors ${
                                  (cfg?.stringsCount ?? 0) === sVal
                                    ? 'bg-slate-900 text-white font-medium'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {sVal === 0 ? 'Off' : `${sVal}S`}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      {stringList.length === 0 ? (
                        <div className="text-[11px] text-slate-400">
                          {lang === 'my'
                            ? 'Off ဖြစ်နေပါသည် — 1S (သို့) 2S ကိုရွေးပြီး Solar အချပ်ရေထည့်ပါ'
                            : 'Select 1S or more above to set panels per string.'}
                        </div>
                      ) : (
                        <div className="space-y-2 pt-2 border-t border-slate-100">
                          <div className="text-[11px] text-slate-500">
                            {labels.panelsPerString}
                          </div>
                          {stringList.map((panelCount, sIdx) => (
                            <div
                              key={sIdx}
                              className="flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="inline-flex items-center justify-center px-2 h-7 rounded bg-slate-100 border border-slate-200 font-mono text-xs font-semibold text-slate-800 shrink-0">
                                  {sIdx + 1}S
                                </span>
                                <span className="text-[11px] font-mono text-slate-500 truncate tabular-nums">
                                  {panelCount > 0
                                    ? `${((panelCount * selectedPanel.pmaxW) / 1000).toFixed(2)} kWp · ${(panelCount * summary.panelVocColdV).toFixed(0)}V`
                                    : lang === 'my'
                                      ? '0 ချပ်'
                                      : '0 panels'}
                                </span>
                              </div>
                              <div className="inline-flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Decrease string ${sIdx + 1} panels`}
                                  onClick={() =>
                                    updateSingleStringPanels(
                                      ev.mpptIndex,
                                      sIdx,
                                      Math.max(0, panelCount - 1)
                                    )
                                  }
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <input
                                  type="number"
                                  min={0}
                                  max={40}
                                  value={panelCount}
                                  onChange={(e) =>
                                    updateSingleStringPanels(
                                      ev.mpptIndex,
                                      sIdx,
                                      Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                  className="w-14 h-8 text-center font-mono text-sm tabular-nums border border-slate-300 rounded-md bg-white focus:outline-none focus:border-amber-600"
                                />
                                <button
                                  type="button"
                                  aria-label={`Increase string ${sIdx + 1} panels`}
                                  onClick={() =>
                                    updateSingleStringPanels(
                                      ev.mpptIndex,
                                      sIdx,
                                      panelCount + 1
                                    )
                                  }
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Metrics Grid */}
                {ev.totalPanels > 0 && (
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] font-sans text-slate-500">
                        {lang === 'my' ? 'စုစုပေါင်း' : 'Total'}
                      </div>
                      <div className="font-semibold text-slate-900">
                        {ev.totalPanels} {lang === 'my' ? 'ချပ်' : 'pcs'} ·{' '}
                        {(ev.totalPowerW / 1000).toFixed(2)} kWp
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-slate-500">
                        {labels.impIsc}
                      </div>
                      <div
                        className={
                          ev.totalIscA > ev.maxIscLimitA
                            ? 'text-red-700 font-semibold'
                            : ev.totalImpA > ev.maxImpLimitA
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-800'
                        }
                      >
                        {ev.totalImpA.toFixed(1)} / {ev.totalIscA.toFixed(1)}A
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-slate-500">
                        {labels.hotVmp}
                      </div>
                      <div
                        className={
                          ev.vmpHotV < selectedInverter.mpptMinV
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-800'
                        }
                      >
                        {ev.vmpHotV.toFixed(1)}V
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-slate-500">
                        {labels.coldVoc}
                      </div>
                      <div
                        className={
                          ev.vocColdV > summary.effectiveMaxDcVoltageV
                            ? 'text-red-700 font-semibold'
                            : 'text-slate-800'
                        }
                      >
                        {ev.vocColdV.toFixed(1)}V
                      </div>
                    </div>
                  </div>
                )}

                {/* Issues */}
                {ev.severity !== 'unused' && (
                  <div className="space-y-1 pt-2 border-t border-slate-100">
                    {ev.issues.map((issue, idx) => (
                      <div
                        key={`card-issue-${issue.code}-${idx}`}
                        className={`flex items-start gap-1.5 text-xs ${
                          issue.level === 'danger'
                            ? 'text-red-700 font-medium'
                            : issue.level === 'warning'
                              ? 'text-amber-700 font-medium'
                              : 'text-emerald-800'
                        }`}
                      >
                        {issue.level === 'danger' && (
                          <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        )}
                        {issue.level === 'warning' && (
                          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        )}
                        {issue.level === 'safe' && (
                          <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        )}
                        <span>{lang === 'my' ? issue.messageMy : issue.messageEn}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Desktop & Tablet Landscape Engineering Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">MPPT</th>
                <th className="py-3 px-4 whitespace-nowrap">{labels.strings}</th>
                <th className="py-3 px-4 whitespace-nowrap">{labels.panelsPerString}</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  {lang === 'my' ? 'စုစုပေါင်း' : 'Panels / Power'}
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">{labels.hotVmp}</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">{labels.coldVoc}</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">{labels.impIsc}</th>
                <th className="py-3 px-4 whitespace-nowrap">
                  {lang === 'my' ? 'စစ်ဆေးချက်' : 'Safety & MPPT Check'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {summary.mpptEvaluations.map((ev) => {
                const cfg = mpptConfigs.find((c) => c.mpptIndex === ev.mpptIndex);
                const isInspected = activeEval?.mpptIndex === ev.mpptIndex;

                return (
                  <tr
                    key={ev.mpptIndex}
                    onClick={() => setInspectedMppt(ev.mpptIndex)}
                    className={`transition-colors cursor-pointer ${
                      isInspected ? 'bg-amber-50/40' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">
                        MPPT {ev.mpptIndex}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        Max {ev.maxStringsLimit}S · {ev.maxImpLimitA}/{ev.maxIscLimitA}A
                      </div>
                    </td>

                    {/* Strings selector */}
                    <td className="py-3.5 px-4 whitespace-nowrap align-top" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden bg-white">
                        {Array.from(
                          { length: ev.maxStringsLimit + 1 },
                          (_, s) => s
                        ).map((sVal) => (
                          <button
                            key={sVal}
                            type="button"
                            onClick={() => updateStringsCount(ev.mpptIndex, sVal)}
                            className={`px-2.5 py-1 text-xs font-mono tabular-nums transition-colors ${
                              (cfg?.stringsCount ?? 0) === sVal
                                ? 'bg-slate-900 text-white font-medium'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {sVal === 0 ? 'Off' : `${sVal}S`}
                          </button>
                        ))}
                      </div>
                    </td>

                    {/* Panels per string independent steppers (1S, 2S, ...) */}
                    <td className="py-3.5 px-4 whitespace-nowrap align-top" onClick={(e) => e.stopPropagation()}>
                      {(() => {
                        const stringList = cfg ? resolveChannelStringPanels(cfg) : [];
                        if (stringList.length === 0) {
                          return <span className="text-xs text-slate-400">—</span>;
                        }
                        return (
                          <div className="space-y-1.5">
                            {stringList.map((panelCount, sIdx) => (
                              <div key={sIdx} className="inline-flex items-center gap-1.5 block">
                                <span className="inline-flex items-center justify-center w-7 h-8 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] font-semibold text-slate-700 shrink-0">
                                  {sIdx + 1}S
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Decrease string ${sIdx + 1} panels`}
                                  onClick={() =>
                                    updateSingleStringPanels(
                                      ev.mpptIndex,
                                      sIdx,
                                      Math.max(0, panelCount - 1)
                                    )
                                  }
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <input
                                  type="number"
                                  min={0}
                                  max={40}
                                  value={panelCount}
                                  onChange={(e) =>
                                    updateSingleStringPanels(
                                      ev.mpptIndex,
                                      sIdx,
                                      Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                  className="w-14 h-8 text-center font-mono text-sm tabular-nums border border-slate-300 rounded-md bg-white focus:outline-none focus:border-amber-600"
                                />
                                <button
                                  type="button"
                                  aria-label={`Increase string ${sIdx + 1} panels`}
                                  onClick={() =>
                                    updateSingleStringPanels(
                                      ev.mpptIndex,
                                      sIdx,
                                      panelCount + 1
                                    )
                                  }
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Total panels / power */}
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                      {ev.totalPanels > 0 ? (
                        <div>
                          <div className="font-semibold text-slate-900">
                            {ev.totalPanels} {lang === 'my' ? 'ချပ်' : 'pcs'}
                          </div>
                          {ev.stringPanels.filter((n) => n > 0).length > 1 && (
                            <div className="text-[11px] text-slate-500">
                              ({ev.stringPanels.filter((n) => n > 0).join('+')})
                            </div>
                          )}
                          <div className="text-xs text-slate-500">
                            {(ev.totalPowerW / 1000).toFixed(2)} kWp
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* Hot Vmp */}
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {ev.totalPanels > 0 ? (
                        <span
                          className={
                            ev.vmpHotV < selectedInverter.mpptMinV
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-900'
                          }
                        >
                          {ev.vmpHotV.toFixed(1)}V
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* Cold Voc */}
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {ev.totalPanels > 0 ? (
                        <span
                          className={
                            ev.vocColdV > summary.effectiveMaxDcVoltageV
                              ? 'text-red-700 font-semibold'
                              : 'text-slate-900'
                          }
                        >
                          {ev.vocColdV.toFixed(1)}V
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* Imp / Isc */}
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {ev.totalPanels > 0 ? (
                        <div>
                          <span
                            className={
                              ev.totalIscA > ev.maxIscLimitA
                                ? 'text-red-700 font-semibold'
                                : ev.totalImpA > ev.maxImpLimitA
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-700'
                            }
                          >
                            {ev.totalImpA.toFixed(1)} / {ev.totalIscA.toFixed(1)}A
                          </span>
                          <div className="text-[11px] text-slate-400">
                            Max {ev.maxImpLimitA} / {ev.maxIscLimitA}A
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* Diagnostic Status & Message */}
                    <td className="py-3.5 px-4 min-w-[240px]">
                      {ev.severity === 'unused' ? (
                        <span className="text-xs text-slate-400">
                          {lang === 'my' ? 'MPPT ပိတ်ထားသည်' : 'Channel unused'}
                        </span>
                      ) : (
                        <div className="space-y-1">
                          {ev.issues.map((issue, idx) => (
                            <div
                              key={`${issue.code}-${idx}`}
                              className={`flex items-start gap-1.5 text-xs ${
                                issue.level === 'danger'
                                  ? 'text-red-700 font-medium'
                                  : issue.level === 'warning'
                                    ? 'text-amber-700 font-medium'
                                    : 'text-emerald-800'
                              }`}
                            >
                              {issue.level === 'danger' && (
                                <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                              )}
                              {issue.level === 'warning' && (
                                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                              )}
                              {issue.level === 'safe' && (
                                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                              )}
                              <span>{lang === 'my' ? issue.messageMy : issue.messageEn}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
