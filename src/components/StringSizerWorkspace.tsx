import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  Wand2,
  Zap,
} from 'lucide-react';
import { pickLang, t } from '../i18n/translations';
import {
  Inverter,
  Language,
  MpptChannelConfig,
  SiteClimate,
  SolarPanel,
  StringSizingSummary,
} from '../types/solar';
import {
  AutoStringResult,
  buildSmartAutoMpptConfigs,
  formatMpptSpecList,
  getTotalInverterStrings,
  resolveChannelStringPanels,
} from '../utils/solarMath';
import solarArrayHeroImg from '../assets/images/solar_array_hero_1796565359671.jpg';

interface StringSizerWorkspaceProps {
  lang: Language;
  panels: SolarPanel[];
  inverters: Inverter[];
  selectedPanelId: string;
  selectedInverterId: string;
  onSelectPanel: (id: string) => void;
  onSelectInverter: (id: string) => void;
  mpptConfigs: MpptChannelConfig[];
  onChangeMpptConfigs: (next: MpptChannelConfig[]) => void;
  onAutoFillMppts: () => void;
  onClearMppts: () => void;
  climate: SiteClimate;
  summary: StringSizingSummary | null;
  onOpenPanelDb: () => void;
  onOpenInverterDb: () => void;
}

export const StringSizerWorkspace: React.FC<StringSizerWorkspaceProps> = ({
  lang,
  panels,
  inverters,
  selectedPanelId,
  selectedInverterId,
  onSelectPanel,
  onSelectInverter,
  mpptConfigs,
  onChangeMpptConfigs,
  onAutoFillMppts,
  onClearMppts,
  climate,
  summary,
  onOpenPanelDb,
  onOpenInverterDb,
}) => {
  const labels = t(lang);

  const normalizeBrandKey = (raw?: string) => {
    const trimmed = (raw || '').trim().toLowerCase();
    return trimmed || '__other__';
  };

  const displayBrandLabel = (raw?: string) => (raw || '').trim() || 'Other';

  const selectedPanel = useMemo(
    () => panels.find((p) => p.id === selectedPanelId) ?? panels[0] ?? null,
    [panels, selectedPanelId]
  );

  const selectedInverter = useMemo(
    () => inverters.find((i) => i.id === selectedInverterId) ?? inverters[0] ?? null,
    [inverters, selectedInverterId]
  );

  const panelBrands = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const p of panels) {
      const key = normalizeBrandKey(p.manufacturer);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label: displayBrandLabel(p.manufacturer), count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [panels]);

  const inverterBrands = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const inv of inverters) {
      const key = normalizeBrandKey(inv.manufacturer);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label: displayBrandLabel(inv.manufacturer), count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [inverters]);

  const [panelBrandFilter, setPanelBrandFilter] = useState<string>(() =>
    selectedPanel ? normalizeBrandKey(selectedPanel.manufacturer) : '__ALL__'
  );
  const [inverterBrandFilter, setInverterBrandFilter] = useState<string>(() =>
    selectedInverter ? normalizeBrandKey(selectedInverter.manufacturer) : '__ALL__'
  );

  useEffect(() => {
    if (!selectedPanel) return;
    const activeBrand = normalizeBrandKey(selectedPanel.manufacturer);
    if (panelBrandFilter !== '__ALL__' && panelBrandFilter !== activeBrand) {
      setPanelBrandFilter(activeBrand);
    }
  }, [selectedPanel?.id, selectedPanel?.manufacturer]);

  const [autoTargetInput, setAutoTargetInput] = useState<string>('');
  const [autoFeedback, setAutoFeedback] = useState<{
    result: AutoStringResult;
    requested?: number;
  } | null>(null);

  useEffect(() => {
    setAutoFeedback(null);
  }, [selectedPanel?.id, selectedInverter?.id]);

  const handleRunAutoStringing = () => {
    if (!selectedPanel || !selectedInverter) return;
    const trimmed = autoTargetInput.trim();
    const parsed = trimmed === '' ? undefined : Number(trimmed);
    const desired =
      typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0
        ? Math.round(parsed)
        : undefined;
    const result = buildSmartAutoMpptConfigs(selectedPanel, selectedInverter, climate, desired);
    onChangeMpptConfigs(result.configs);
    setAutoFeedback({ result, requested: desired });
  };

  useEffect(() => {
    if (!selectedInverter) return;
    const activeBrand = normalizeBrandKey(selectedInverter.manufacturer);
    if (inverterBrandFilter !== '__ALL__' && inverterBrandFilter !== activeBrand) {
      setInverterBrandFilter(activeBrand);
    }
  }, [selectedInverter?.id, selectedInverter?.manufacturer]);

  const filteredPanelsByBrand = useMemo(() => {
    const list =
      panelBrandFilter === '__ALL__'
        ? [...panels]
        : panels.filter((p) => normalizeBrandKey(p.manufacturer) === panelBrandFilter);
    return list.sort((a, b) => a.pmaxW - b.pmaxW || a.model.localeCompare(b.model));
  }, [panels, panelBrandFilter]);

  const filteredInvertersByBrand = useMemo(() => {
    const list =
      inverterBrandFilter === '__ALL__'
        ? [...inverters]
        : inverters.filter((i) => normalizeBrandKey(i.manufacturer) === inverterBrandFilter);
    return list.sort((a, b) => a.acPowerKw - b.acPowerKw || a.model.localeCompare(b.model));
  }, [inverters, inverterBrandFilter]);

  const handleSelectPanelBrand = (nextBrandKey: string) => {
    setPanelBrandFilter(nextBrandKey);
    if (nextBrandKey === '__ALL__') return;
    const matches = panels
      .filter((p) => normalizeBrandKey(p.manufacturer) === nextBrandKey)
      .sort((a, b) => a.pmaxW - b.pmaxW || a.model.localeCompare(b.model));
    if (matches.length > 0 && (!selectedPanel || normalizeBrandKey(selectedPanel.manufacturer) !== nextBrandKey)) {
      onSelectPanel(matches[0].id);
    }
  };

  const handleSelectInverterBrand = (nextBrandKey: string) => {
    setInverterBrandFilter(nextBrandKey);
    if (nextBrandKey === '__ALL__') return;
    const matches = inverters
      .filter((i) => normalizeBrandKey(i.manufacturer) === nextBrandKey)
      .sort((a, b) => a.acPowerKw - b.acPowerKw || a.model.localeCompare(b.model));
    if (matches.length > 0 && (!selectedInverter || normalizeBrandKey(selectedInverter.manufacturer) !== nextBrandKey)) {
      onSelectInverter(matches[0].id);
    }
  };

  const updateStringsCount = (mpptIndex: number, nextStringsCount: number) => {
    setAutoFeedback(null);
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
  };

  const updateSingleStringPanels = (
    mpptIndex: number,
    stringIdx: number,
    nextCount: number
  ) => {
    setAutoFeedback(null);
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
  };

  const applySeriesToAllActive = (panelsCount: number) => {
    setAutoFeedback(null);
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
        <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {pickLang(
            lang,
            'No Solar Panel or Inverter records found in database.',
            'Solar ချပ် သို့မဟုတ် Inverter ဒေတာ မရှိသေးပါ။',
            '数据库中暂无光伏组件或逆变器记录。'
          )}
        </p>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">
          {pickLang(
            lang,
            'Add a Solar Panel and Inverter to begin sizing.',
            'Solar ချပ်နှင့် Inverter စာရင်းထဲမှ ရွေးချယ် သို့မဟုတ် ထည့်သွင်းပါ။',
            '请添加或选择光伏组件与逆变器以开始设计。'
          )}
        </p>
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={onOpenPanelDb}
            className="px-4 py-2 text-sm font-medium bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-md hover:bg-slate-800 dark:hover:bg-amber-400 whitespace-nowrap shrink-0"
          >
            {labels.managePanels}
          </button>
          <button
            onClick={onOpenInverterDb}
            className="px-4 py-2 text-sm font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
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
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="relative bg-slate-950 text-white px-4 py-5 sm:px-6 sm:py-6 overflow-hidden">
          <img
            src={solarArrayHeroImg}
            alt="Solar PV Array"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/85 to-slate-950/60" />

          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="max-w-2xl">
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight text-white text-balance">
                {labels.heroTitle}
              </h1>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setAutoFeedback(null);
                  onAutoFillMppts();
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
              >
                <Zap className="w-4 h-4" />
                {labels.autoFillOptimal}
              </button>
            </div>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 p-4 sm:p-6">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{labels.totalPanelsOnInv}</div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalPanels}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {pickLang(lang, 'panels', 'ချပ်', '块')}
              </span>
            </div>
            <div
              className={`mt-1 text-[11px] sm:text-xs tabular-nums ${
                summary.exceedsMaxDcPower
                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {labels.maxCapacityHint}: ~{summary.maxRecommendedPanelsPerInverter}{' '}
              {pickLang(lang, 'panels', 'ချပ်', '块')}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{labels.totalDcPower}</div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {(summary.totalDcPowerW / 1000).toFixed(2)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">kWp</span>
            </div>
            <div
              className={`mt-1 text-[11px] sm:text-xs tabular-nums ${
                summary.exceedsMaxDcPower
                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Max DC: {(selectedInverter.maxDcPowerW / 1000).toFixed(2)} kW
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{labels.dcAcRatio}</div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.dcAcRatio.toFixed(2)}
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                ({selectedInverter.acPowerKw} kW AC)
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {summary.dcAcRatio >= 1.0 && summary.dcAcRatio <= 1.35
                ? pickLang(
                    lang,
                    'Optimal ratio (1.00–1.35)',
                    'သင့်တော်သော DC/AC အချိုး (1.0–1.35)',
                    '最佳容配比 (1.00–1.35)'
                  )
                : summary.dcAcRatio > 1.35
                  ? pickLang(
                      lang,
                      'High DC oversizing',
                      'DC Oversize မြင့်နေပါသည်',
                      '直流超配偏高'
                    )
                  : pickLang(
                      lang,
                      'Under-paneled (< 1.00)',
                      'DC Watt ထပ်တိုးနိုင်ပါသေးသည်',
                      '组件配置偏少 (< 1.00)'
                    )}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {pickLang(lang, 'Site Safety Status', 'ဘေးကင်းရေး အခြေအနေ', '安全校核状态')}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              {summary.overallSeverity === 'safe' && (
                <>
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="text-xl font-semibold text-emerald-800 dark:text-emerald-300">
                    {labels.statusSafe}
                  </span>
                </>
              )}
              {summary.overallSeverity === 'warning' && (
                <>
                  <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-xl font-semibold text-amber-700 dark:text-amber-300">
                    {labels.statusWarning}
                  </span>
                </>
              )}
              {summary.overallSeverity === 'danger' && (
                <>
                  <ShieldAlert className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0" />
                  <span className="text-xl font-semibold text-red-700 dark:text-red-400">
                    {labels.statusDanger}
                  </span>
                </>
              )}
              {summary.overallSeverity === 'unused' && (
                <span className="text-xl font-semibold text-slate-500 dark:text-slate-400">
                  {labels.statusUnused}
                </span>
              )}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {pickLang(lang, 'Safe String', 'Safe String', '安全串联范围')}:{' '}
              {summary.isRangeValid
                ? `${summary.recommendedMinPanels}–${summary.recommendedMaxPanels} ${pickLang(
                    lang,
                    'panels',
                    'ချပ်',
                    '块'
                  )}`
                : pickLang(lang, 'Incompatible', 'မကိုက်ညီပါ', '不匹配')}
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Boxes: Min Panels per String & Max Panels per Inverter */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
        {(() => {
          const hasBelowMinString = summary.mpptEvaluations.some(
            (ev) => ev.severity !== 'unused' && ev.issues.some((i) => i.code === 'BELOW_MPPT_HOT')
          );
          return (
            <div
              className={`rounded-lg border px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                hasBelowMinString
                  ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-400 dark:border-amber-500/80'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span>
                    {pickLang(
                      lang,
                      'Min Panels per String (MPPT Min ÷ Hot Vmp)',
                      'String တစ်ခုလျှင် အနည်းဆုံး (MPPT Min ÷ Hot Vmp)',
                      '单串最小组件数 (MPPT Min ÷ 高温 Vmp)'
                    )}
                  </span>
                  {hasBelowMinString && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {pickLang(lang, 'Below min', 'အနည်းဆုံးအောက်', '低于下限')}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {selectedInverter.mpptMinV} V ÷ {summary.panelVmpHotV.toFixed(1)} V ={' '}
                  {(summary.panelVmpHotV > 0
                    ? selectedInverter.mpptMinV / summary.panelVmpHotV
                    : 0
                  ).toFixed(2)}
                </div>
              </div>
              <div className="flex items-baseline gap-2 shrink-0">
                <span
                  className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums ${
                    hasBelowMinString
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {summary.minPanelsByMppt}
                </span>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {pickLang(lang, 'panels / string', 'ချပ် / string', '块 / 串')}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  ({(summary.minPanelsByMppt * selectedPanel.pmaxW).toLocaleString()} W)
                </span>
              </div>
            </div>
          );
        })()}

        {(() => {
          const maxPanelsByPower =
            selectedPanel.pmaxW > 0
              ? Math.floor(selectedInverter.maxDcPowerW / selectedPanel.pmaxW)
              : 0;
          const isOverPower = summary.exceedsMaxDcPower;
          const excessPanels = Math.max(0, summary.totalPanels - maxPanelsByPower);
          return (
            <div
              className={`rounded-lg border px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                isOverPower
                  ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-400 dark:border-amber-500/80'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span>
                    {pickLang(
                      lang,
                      'Max Panels per Inverter (Max DC ÷ Panel Watt)',
                      'Max DC ÷ Solar Watt (အများဆုံး Solar အချပ်ရေ)',
                      '单台逆变器最大组件数 (Max DC ÷ 组件功率)'
                    )}
                  </span>
                  {isOverPower && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {pickLang(
                        lang,
                        `+${excessPanels} over`,
                        `+${excessPanels} ချပ် ကျော်`,
                        `超出 +${excessPanels} 块`
                      )}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {selectedInverter.maxDcPowerW.toLocaleString()} W ÷ {selectedPanel.pmaxW} W ={' '}
                  {(selectedPanel.pmaxW > 0
                    ? selectedInverter.maxDcPowerW / selectedPanel.pmaxW
                    : 0
                  ).toFixed(2)}
                </div>
              </div>
              <div className="flex items-baseline gap-2 shrink-0">
                <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {maxPanelsByPower}
                </span>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {pickLang(lang, 'panels max', 'ချပ် (အများဆုံး)', '块（上限）')}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  ({(maxPanelsByPower * selectedPanel.pmaxW).toLocaleString()} W)
                </span>
              </div>
            </div>
          );
        })()}
      </section>

      {/* Section 1: Equipment Selection (Full-Width 2-Column) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {labels.equipmentTitle}
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">

            {/* Solar Panel Selector (Brand + Model) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {labels.selectPanel}
                </span>
                <button
                  type="button"
                  onClick={onOpenPanelDb}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5" />
                  {labels.managePanels}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="panel-brand-select"
                    className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                  >
                    {labels.selectPanelBrand}
                  </label>
                  <select
                    id="panel-brand-select"
                    value={panelBrandFilter}
                    onChange={(e) => handleSelectPanelBrand(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 dark:focus:border-amber-500"
                  >
                    <option value="__ALL__">
                      {labels.allBrands} ({panels.length})
                    </option>
                    {panelBrands.map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label} ({b.count})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-7">
                  <label
                    htmlFor="panel-select"
                    className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                  >
                    {labels.selectPanelModel}
                  </label>
                  <select
                    id="panel-select"
                    value={selectedPanel.id}
                    onChange={(e) => onSelectPanel(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 dark:focus:border-amber-500"
                  >
                    {filteredPanelsByBrand.map((p) => (
                      <option key={p.id} value={p.id}>
                        {panelBrandFilter === '__ALL__'
                          ? `${p.manufacturer} — ${p.model}`
                          : p.model}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 pt-1 text-xs tabular-nums">
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Pmax</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedPanel.pmaxW}W
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Voc STC</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedPanel.vocV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Vmp STC</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedPanel.vmpV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Imp / Isc</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedPanel.impA}/{selectedPanel.iscA}A
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Coeff Voc</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedPanel.tempCoeffVocPct}%/°C
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Coeff Vmp</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedPanel.tempCoeffVmpPct}%/°C
                  </div>
                </div>
              </div>
            </div>

            {/* Inverter Selector (Brand + Model) */}
            <div className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800 lg:pt-0 lg:border-t-0 lg:border-l lg:pl-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {labels.selectInverter}
                </span>
                <button
                  type="button"
                  onClick={onOpenInverterDb}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5" />
                  {labels.manageInverters}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="inverter-brand-select"
                    className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                  >
                    {labels.selectInverterBrand}
                  </label>
                  <select
                    id="inverter-brand-select"
                    value={inverterBrandFilter}
                    onChange={(e) => handleSelectInverterBrand(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 dark:focus:border-amber-500"
                  >
                    <option value="__ALL__">
                      {labels.allBrands} ({inverters.length})
                    </option>
                    {inverterBrands.map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label} ({b.count})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-7">
                  <label
                    htmlFor="inverter-select"
                    className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                  >
                    {labels.selectInverterModel}
                  </label>
                  <select
                    id="inverter-select"
                    value={selectedInverter.id}
                    onChange={(e) => onSelectInverter(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 dark:focus:border-amber-500"
                  >
                    {filteredInvertersByBrand.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inverterBrandFilter === '__ALL__'
                          ? `${inv.manufacturer} — ${inv.model}`
                          : inv.model}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 pt-1 text-xs tabular-nums">
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Max DC V</div>
                  <div className="font-mono font-medium text-red-700 dark:text-red-400">
                    {selectedInverter.maxDcVoltageV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Rated PV Voltage</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedInverter.startVoltageV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">MPPT Min</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedInverter.mpptMinV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">MPPT Max</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedInverter.mpptMaxV}V
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">MPPT · Strings</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {selectedInverter.stringsPerMpptList
                      ? `${selectedInverter.mpptCount} (${formatMpptSpecList(
                          selectedInverter.stringsPerMpptList,
                          selectedInverter.stringsPerMppt,
                          selectedInverter.mpptCount,
                          '+'
                        )})`
                      : `${selectedInverter.mpptCount} × ${selectedInverter.stringsPerMppt}`}{' '}
                    <span className="text-slate-500 dark:text-slate-400 font-normal">
                      ({getTotalInverterStrings(selectedInverter)}S)
                    </span>
                  </div>
                </div>
                <div className="py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Imp / Isc</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate" title={`${formatMpptSpecList(selectedInverter.maxImpPerMpptList, selectedInverter.maxImpPerMpptA, selectedInverter.mpptCount)} / ${formatMpptSpecList(selectedInverter.maxIscPerMpptList, selectedInverter.maxIscPerMpptA, selectedInverter.mpptCount)}A`}>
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

      {/* Section 3: Calculated Safe String Limits Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{labels.safeRangeTitle}</h2>
          {summary.optimalPanelsPerString > 0 && (
            <button
              type="button"
              onClick={() => applySeriesToAllActive(summary.optimalPanelsPerString)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              {pickLang(
                lang,
                `Set All Strings to ${summary.optimalPanelsPerString} Panels`,
                `MPPT အားလုံးတွင် ${summary.optimalPanelsPerString} ချပ်ထားမည်`,
                `全部组串设为 ${summary.optimalPanelsPerString} 块`
              )}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800">
          <div className="pt-2 sm:pt-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">{labels.minSeriesLabel}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {summary.recommendedMinPanels}{' '}
              <span className="text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                {pickLang(lang, 'panels', 'ချပ်', '块')}
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {pickLang(lang, 'Hot Vmp', 'Hot Vmp', '高温 Vmp')}:{' '}
              {(summary.recommendedMinPanels * summary.panelVmpHotV).toFixed(0)}V ≥{' '}
              {selectedInverter.mpptMinV}V
            </div>
          </div>

          <div className="pt-2 sm:pt-0 sm:pl-4">
            <div className="text-xs text-amber-700 dark:text-amber-400 font-medium">
              {labels.optimalSeriesLabel}
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
              {summary.optimalPanelsPerString}{' '}
              <span className="text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                {pickLang(lang, 'panels', 'ချပ်', '块')}
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {pickLang(lang, 'Near Nominal', 'Target Nominal', '接近额定电压')}{' '}
              {selectedInverter.nominalDcVoltageV}V
            </div>
          </div>

          <div className="pt-2 sm:pt-0 sm:pl-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{labels.maxMpptLabel}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {summary.recommendedMaxPanels}{' '}
              <span className="text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                {pickLang(lang, 'panels', 'ချပ်', '块')}
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              MPPT Max: ≤ {selectedInverter.mpptMaxV}V
            </div>
          </div>

          <div className="pt-2 sm:pt-0 sm:pl-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{labels.maxVocLabel}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400 mt-1">
              {summary.maxPanelsByVoc}{' '}
              <span className="text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                {pickLang(lang, 'panels', 'ချပ်', '块')}
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {pickLang(lang, 'Cold Voc', 'Cold Voc', '低温 Voc')}:{' '}
              {(summary.maxPanelsByVoc * summary.panelVocColdV).toFixed(0)}V ≤{' '}
              {summary.effectiveMaxDcVoltageV.toFixed(0)}V
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Per-MPPT String Allocation */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {labels.mpptBuilderTitle}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {pickLang(
                lang,
                'Enter total panels (or leave blank for max safe) and auto-balance across MPPTs.',
                'စုစုပေါင်း Solar ချပ်ရေထည့်ပါ (သို့) ဗလာထားပြီး Max Safe အလိုအလျောက်ခွဲပေးနိုင်ပါသည်။',
                '输入组件总数（留空则按最大安全配置），自动均衡分配至各路 MPPT。'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1.5">
              <label
                htmlFor="mppt-auto-target"
                className="text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                {pickLang(lang, 'Panels', 'အချပ်ရေ', '组件数')}
              </label>
              <input
                id="mppt-auto-target"
                type="number"
                min={1}
                max={200}
                value={autoTargetInput}
                onChange={(e) => {
                  setAutoTargetInput(e.target.value);
                  if (autoFeedback) setAutoFeedback(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleRunAutoStringing();
                  }
                }}
                placeholder={pickLang(lang, 'Max Safe', 'Max Safe', '最大安全')}
                className="w-24 h-8 px-2 text-center font-mono text-xs tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
              />
            </div>

            <button
              type="button"
              onClick={handleRunAutoStringing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {pickLang(lang, 'MPPT Auto Stringing', 'MPPT Auto Stringing', 'MPPT 自动组串')}
            </button>

            <button
              type="button"
              onClick={() => {
                setAutoFeedback(null);
                onClearMppts();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {labels.clearMppts}
            </button>
          </div>
        </div>

        {/* Auto Stringing Feedback Notice */}
        {autoFeedback && (() => {
          const { result, requested } = autoFeedback;
          const activeBreakdown = result.configs
            .filter((c) => c.stringsCount > 0)
            .map((c) => {
              const list = resolveChannelStringPanels(c);
              return `MPPT ${c.mpptIndex}: ${list.join('+')}`;
            })
            .join(' · ');

          const isWarn =
            result.status === 'capped_by_power' ||
            result.status === 'capped_by_voltage' ||
            result.status === 'below_min_string';
          const isDanger = result.status === 'incompatible';

          return (
            <div
              role="status"
              className={`mx-4 mt-4 sm:mx-5 flex items-start gap-2 rounded-lg border px-3.5 py-2 text-xs leading-relaxed ${
                isDanger
                  ? 'border-red-400 dark:border-red-500/70 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                  : isWarn
                    ? 'border-amber-400 dark:border-amber-500/70 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                    : 'border-emerald-400 dark:border-emerald-500/70 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              {isDanger ? (
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
              ) : isWarn ? (
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <div>
                {result.status === 'incompatible' &&
                  pickLang(
                    lang,
                    'No safe MPPT auto-string layout found for this panel and inverter combination.',
                    'ဤ Solar နှင့် Inverter အတွဲအတွက် စိတ်ချရသော Auto Stringing အစီအစဉ် မရှိပါ။',
                    '当前组件与逆变器参数组合无法生成安全自动组串方案。'
                  )}
                {result.status === 'ok' &&
                  pickLang(
                    lang,
                    `Auto-strung ${result.totalPanels} panels safely (${activeBreakdown}).`,
                    `${result.totalPanels} ချပ်ကို စိတ်ချရစွာ အလိုအလျောက်ခွဲပေးပြီးပါပြီ (${activeBreakdown})။`,
                    `已安全自动分配 ${result.totalPanels} 块组件（${activeBreakdown}）。`
                  )}
                {result.status === 'capped_by_power' &&
                  pickLang(
                    lang,
                    `Requested ${requested} panels exceeds Max DC Power limit — auto-capped at ${result.totalPanels} safe panels (${activeBreakdown}).`,
                    `ထည့်သွင်းသော ${requested} ချပ်သည် Max DC Power ထက်ကျော်နေ၍ အများဆုံးစိတ်ချရသော ${result.totalPanels} ချပ်သို့ ကန့်သတ်ခွဲပေးထားပါသည် (${activeBreakdown})။`,
                    `输入的 ${requested} 块超过最大输入功率限制，已自动限制为 ${result.totalPanels} 块安全配置（${activeBreakdown}）。`
                  )}
                {result.status === 'capped_by_voltage' &&
                  pickLang(
                    lang,
                    `Requested ${requested} panels exceeds safe Cold Voc / MPPT string capacity — auto-capped at ${result.totalPanels} safe panels (${activeBreakdown}).`,
                    `ထည့်သွင်းသော ${requested} ချပ်သည် Cold Voc / MPPT အကန့်အသတ်ထက်ကျော်နေ၍ အများဆုံးစိတ်ချရသော ${result.totalPanels} ချပ်သို့ ကန့်သတ်ခွဲပေးထားပါသည် (${activeBreakdown})။`,
                    `输入的 ${requested} 块超过低温 Voc / MPPT 容量上限，已自动限制为 ${result.totalPanels} 块安全配置（${activeBreakdown}）。`
                  )}
                {result.status === 'below_min_string' &&
                  pickLang(
                    lang,
                    `Placed ${result.totalPanels} panels on MPPT 1, which is below the recommended minimum (${summary.minPanelsByMppt} panels / string).`,
                    `${result.totalPanels} ချပ်ကို MPPT 1 တွင်ထည့်ထားပါသည် — String အနည်းဆုံး (${summary.minPanelsByMppt} ချပ်) အောက် ရောက်နေပါသည်။`,
                    `已将 ${result.totalPanels} 块放入 MPPT 1，但低于建议单串最小数量 (${summary.minPanelsByMppt} 块/串)。`
                  )}
              </div>
            </div>
          );
        })()}

        {/* Inverter Total Max Panels / Max DC Power Warning Banner */}
        {summary.exceedsMaxDcPower && (() => {
          const maxPanelsByPower =
            selectedPanel.pmaxW > 0
              ? Math.floor(selectedInverter.maxDcPowerW / selectedPanel.pmaxW)
              : 0;
          const excessPanels = Math.max(0, summary.totalPanels - maxPanelsByPower);
          const excessWatts = Math.max(0, summary.totalDcPowerW - selectedInverter.maxDcPowerW);
          return (
            <div
              role="alert"
              className="mx-4 mt-4 sm:mx-5 flex items-start gap-2.5 rounded-lg border border-amber-400 dark:border-amber-500/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-200"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
              <div className="leading-relaxed">
                <span className="font-semibold">
                  {pickLang(
                    lang,
                    'Warning: Exceeds Max Panels per Inverter',
                    'သတိပေးချက် — Max Panels per Inverter ထက် ကျော်နေပါသည်',
                    '警告：已超出单台逆变器最大组件上限'
                  )}
                </span>{' '}
                —{' '}
                {pickLang(
                  lang,
                  `Total ${summary.totalPanels} panels (${summary.totalDcPowerW.toLocaleString()} W) exceeds the ${maxPanelsByPower}-panel max (${selectedInverter.maxDcPowerW.toLocaleString()} W) by +${excessPanels} panel${excessPanels === 1 ? '' : 's'} (+${excessWatts.toLocaleString()} W). Inverter clipping may occur at peak sunlight.`,
                  `စုစုပေါင်း ${summary.totalPanels} ချပ် (${summary.totalDcPowerW.toLocaleString()} W) သည် အများဆုံး ${maxPanelsByPower} ချပ် (${selectedInverter.maxDcPowerW.toLocaleString()} W) ထက် +${excessPanels} ချပ် (+${excessWatts.toLocaleString()} W) ကျော်နေပါသည်။ နေရောင်ပြင်းချိန် Watt ကန့်သတ် (Clipping) ဖြစ်နိုင်ပါသည်။`,
                  `合计 ${summary.totalPanels} 块 (${summary.totalDcPowerW.toLocaleString()} W) 已超出上限 ${maxPanelsByPower} 块 (${selectedInverter.maxDcPowerW.toLocaleString()} W) 共 +${excessPanels} 块 (+${excessWatts.toLocaleString()} W)，正午强光时段可能发生削峰限功率。`
                )}
              </div>
            </div>
          );
        })()}

        {/* Phone & Tablet Portrait Card Layout */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 lg:hidden">
          {summary.mpptEvaluations.map((ev) => {
            const cfg = mpptConfigs.find((c) => c.mpptIndex === ev.mpptIndex);

            return (
              <div
                key={`card-${ev.mpptIndex}`}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                      MPPT {ev.mpptIndex}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Max {ev.maxStringsLimit}S · {ev.maxImpLimitA}/{ev.maxIscLimitA}A
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      ev.severity === 'danger'
                        ? 'text-red-700 dark:text-red-400'
                        : ev.severity === 'warning'
                          ? 'text-amber-700 dark:text-amber-400'
                          : ev.severity === 'safe'
                            ? 'text-emerald-800 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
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
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{labels.strings}</div>
                        <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-800">
                          {Array.from({ length: ev.maxStringsLimit + 1 }, (_, s) => s).map(
                            (sVal) => (
                              <button
                                key={sVal}
                                type="button"
                                onClick={() => updateStringsCount(ev.mpptIndex, sVal)}
                                className={`px-2.5 py-1.5 text-xs font-mono tabular-nums transition-colors ${
                                  (cfg?.stringsCount ?? 0) === sVal
                                    ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 font-medium'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                              >
                                {sVal === 0 ? 'Off' : `${sVal}S`}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      {stringList.length === 0 ? (
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                          {pickLang(
                            lang,
                            'Select 1S or more above to set panels per string.',
                            'Off ဖြစ်နေပါသည် — 1S (သို့) 2S ကိုရွေးပြီး Solar အချပ်ရေထည့်ပါ',
                            '请选择上方 1S 或更多组串以设置串联组件数。'
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {labels.panelsPerString}
                          </div>
                          {stringList.map((panelCount, sIdx) => (
                            <div
                              key={sIdx}
                              className="flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="inline-flex items-center justify-center px-2 h-7 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                                  {sIdx + 1}S
                                </span>
                                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate tabular-nums">
                                  {panelCount > 0
                                    ? `${((panelCount * selectedPanel.pmaxW) / 1000).toFixed(2)} kWp · ${(panelCount * summary.panelVocColdV).toFixed(0)}V`
                                    : pickLang(lang, '0 panels', '0 ချပ်', '0 块')}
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
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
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
                                  className="w-14 h-8 text-center font-mono text-sm tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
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
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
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
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        {pickLang(lang, 'Total', 'စုစုပေါင်း', '合计')}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {ev.totalPanels} {pickLang(lang, 'pcs', 'ချပ်', '块')} ·{' '}
                        {(ev.totalPowerW / 1000).toFixed(2)} kWp
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        {labels.impIsc}
                      </div>
                      <div
                        className={
                          ev.totalIscA > ev.maxIscLimitA
                            ? 'text-red-700 dark:text-red-400 font-semibold'
                            : ev.totalImpA > ev.maxImpLimitA
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-slate-800 dark:text-slate-200'
                        }
                      >
                        {ev.totalImpA.toFixed(1)} / {ev.totalIscA.toFixed(1)}A
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        {labels.hotVmp} ({summary.tCellHotC}°C)
                      </div>
                      <div
                        className={
                          ev.vmpHotV < selectedInverter.mpptMinV
                            ? 'text-amber-700 dark:text-amber-400 font-semibold'
                            : 'text-slate-800 dark:text-slate-200'
                        }
                      >
                        {ev.vmpHotV.toFixed(1)}V
                      </div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500">
                        STC {ev.vmpStcV.toFixed(1)}V
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                        {labels.coldVoc} ({summary.tCellColdC}°C)
                      </div>
                      <div
                        className={
                          ev.vocColdV > summary.effectiveMaxDcVoltageV
                            ? 'text-red-700 dark:text-red-400 font-semibold'
                            : 'text-slate-800 dark:text-slate-200'
                        }
                      >
                        {ev.vocColdV.toFixed(1)}V
                      </div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500">
                        STC {ev.vocStcV.toFixed(1)}V
                      </div>
                    </div>
                  </div>
                )}

                {/* Issues */}
                {ev.severity !== 'unused' && (
                  <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {ev.issues.map((issue, idx) => (
                      <div
                        key={`card-issue-${issue.code}-${idx}`}
                        className={`flex items-start gap-1.5 text-xs ${
                          issue.level === 'danger'
                            ? 'text-red-700 dark:text-red-400 font-medium'
                            : issue.level === 'warning'
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-emerald-800 dark:text-emerald-400'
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
                        <span>
                          {lang === 'my'
                            ? issue.messageMy
                            : lang === 'zh'
                              ? issue.messageZh
                              : issue.messageEn}
                        </span>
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
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4 whitespace-nowrap">MPPT</th>
                <th className="py-3 px-4 whitespace-nowrap">{labels.strings}</th>
                <th className="py-3 px-4 whitespace-nowrap">{labels.panelsPerString}</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  {pickLang(lang, 'Panels / Power', 'စုစုပေါင်း', '组件数 / 功率')}
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  {labels.hotVmp} ({summary.tCellHotC}°C)
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  {labels.coldVoc} ({summary.tCellColdC}°C)
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">{labels.impIsc}</th>
                <th className="py-3 px-4 whitespace-nowrap">
                  {pickLang(lang, 'Safety & MPPT Check', 'စစ်ဆေးချက်', '安全与 MPPT 校核')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {summary.mpptEvaluations.map((ev) => {
                const cfg = mpptConfigs.find((c) => c.mpptIndex === ev.mpptIndex);

                return (
                  <tr
                    key={ev.mpptIndex}
                    className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        MPPT {ev.mpptIndex}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        Max {ev.maxStringsLimit}S · {ev.maxImpLimitA}/{ev.maxIscLimitA}A
                      </div>
                    </td>

                    {/* Strings selector */}
                    <td className="py-3.5 px-4 whitespace-nowrap align-top" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-800">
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
                                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 font-medium'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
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
                          return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;
                        }
                        return (
                          <div className="space-y-1.5">
                            {stringList.map((panelCount, sIdx) => (
                              <div key={sIdx} className="inline-flex items-center gap-1.5 block">
                                <span className="inline-flex items-center justify-center w-7 h-8 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 shrink-0">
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
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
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
                                  className="w-14 h-8 text-center font-mono text-sm tabular-nums border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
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
                                  className="w-8 h-8 inline-flex items-center justify-center border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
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
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {ev.totalPanels} {pickLang(lang, 'pcs', 'ချပ်', '块')}
                          </div>
                          {ev.stringPanels.filter((n) => n > 0).length > 1 && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              ({ev.stringPanels.filter((n) => n > 0).join('+')})
                            </div>
                          )}
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {(ev.totalPowerW / 1000).toFixed(2)} kWp
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>

                    {/* Hot Vmp */}
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {ev.totalPanels > 0 ? (
                        <div>
                          <span
                            className={
                              ev.vmpHotV < selectedInverter.mpptMinV
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-slate-900 dark:text-slate-100'
                            }
                          >
                            {ev.vmpHotV.toFixed(1)}V
                          </span>
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">
                            STC {ev.vmpStcV.toFixed(1)}V
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>

                    {/* Cold Voc */}
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {ev.totalPanels > 0 ? (
                        <div>
                          <span
                            className={
                              ev.vocColdV > summary.effectiveMaxDcVoltageV
                                ? 'text-red-700 dark:text-red-400 font-semibold'
                                : 'text-slate-900 dark:text-slate-100'
                            }
                          >
                            {ev.vocColdV.toFixed(1)}V
                          </span>
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">
                            STC {ev.vocStcV.toFixed(1)}V
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>

                    {/* Imp / Isc */}
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {ev.totalPanels > 0 ? (
                        <div>
                          <span
                            className={
                              ev.totalIscA > ev.maxIscLimitA
                                ? 'text-red-700 dark:text-red-400 font-semibold'
                                : ev.totalImpA > ev.maxImpLimitA
                                  ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                  : 'text-slate-700 dark:text-slate-200'
                            }
                          >
                            {ev.totalImpA.toFixed(1)} / {ev.totalIscA.toFixed(1)}A
                          </span>
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">
                            Max {ev.maxImpLimitA} / {ev.maxIscLimitA}A
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>

                    {/* Diagnostic Status & Message */}
                    <td className="py-3.5 px-4 min-w-[240px]">
                      {ev.severity === 'unused' ? (
                        <span className="text-xs text-slate-400 dark:text-slate-500">
                          {pickLang(lang, 'Channel unused', 'MPPT ပိတ်ထားသည်', '通道未启用')}
                        </span>
                      ) : (
                        <div className="space-y-1">
                          {ev.issues.map((issue, idx) => (
                            <div
                              key={`${issue.code}-${idx}`}
                              className={`flex items-start gap-1.5 text-xs ${
                                issue.level === 'danger'
                                  ? 'text-red-700 dark:text-red-400 font-medium'
                                  : issue.level === 'warning'
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : 'text-emerald-800 dark:text-emerald-400'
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
                              <span>
                                {lang === 'my'
                                  ? issue.messageMy
                                  : lang === 'zh'
                                    ? issue.messageZh
                                    : issue.messageEn}
                              </span>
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
