import {
  Inverter,
  MpptChannelConfig,
  MpptEvaluation,
  SiteClimate,
  SolarPanel,
  StringSizingSummary,
  ValidationSeverity,
} from '../types/solar';

const STC_TEMP_C = 25;

export function getMpptStringsLimit(inverter: Inverter, mpptIndex1Based: number): number {
  const list = inverter.stringsPerMpptList;
  if (list && list.length > 0) {
    const val = list[mpptIndex1Based - 1];
    if (typeof val === 'number' && val >= 1) return Math.round(val);
    return Math.max(1, Math.round(list[list.length - 1] || inverter.stringsPerMppt || 1));
  }
  return Math.max(1, Math.round(inverter.stringsPerMppt || 1));
}

export function getMpptMaxImpA(inverter: Inverter, mpptIndex1Based: number): number {
  const list = inverter.maxImpPerMpptList;
  if (list && list.length > 0) {
    const val = list[mpptIndex1Based - 1];
    if (typeof val === 'number' && val > 0) return val;
    return list[list.length - 1] || inverter.maxImpPerMpptA;
  }
  return inverter.maxImpPerMpptA;
}

export function getMpptMaxIscA(inverter: Inverter, mpptIndex1Based: number): number {
  const list = inverter.maxIscPerMpptList;
  if (list && list.length > 0) {
    const val = list[mpptIndex1Based - 1];
    if (typeof val === 'number' && val > 0) return val;
    return list[list.length - 1] || inverter.maxIscPerMpptA;
  }
  return inverter.maxIscPerMpptA;
}

export function getTotalInverterStrings(inverter: Inverter): number {
  let total = 0;
  for (let i = 1; i <= inverter.mpptCount; i++) {
    total += getMpptStringsLimit(inverter, i);
  }
  return total;
}

export function formatMpptSpecList(
  list: number[] | undefined,
  fallback: number,
  mpptCount: number,
  separator = ','
): string {
  if (list && list.length > 0) {
    const normalized = Array.from({ length: mpptCount }, (_, idx) => {
      const val = list[idx];
      return typeof val === 'number' && !Number.isNaN(val) ? val : list[list.length - 1] ?? fallback;
    });
    const allSame = normalized.every((v) => v === normalized[0]);
    if (allSame) return String(normalized[0]);
    return normalized.join(separator);
  }
  return String(fallback);
}

export function calculateTempAdjustedVoltage(
  voltageStc: number,
  tempCoeffPctPerC: number,
  cellTempC: number
): number {
  const deltaT = cellTempC - STC_TEMP_C;
  return voltageStc * (1 + (tempCoeffPctPerC / 100) * deltaT);
}

export function resolveChannelStringPanels(channel: MpptChannelConfig): number[] {
  const count = Math.max(0, Math.round(channel.stringsCount || 0));
  if (count <= 0) return [];
  const fallback = Math.max(0, Math.round(channel.panelsPerString || 0));
  return Array.from({ length: count }, (_, idx) => {
    const val = channel.stringPanels?.[idx];
    return typeof val === 'number' && !Number.isNaN(val) ? Math.max(0, Math.round(val)) : fallback;
  });
}

export function evaluateMpptChannel(
  channel: MpptChannelConfig,
  panel: SolarPanel,
  inverter: Inverter,
  panelVocColdV: number,
  panelVmpHotV: number,
  panelVmpColdV: number,
  effectiveMaxDcVoltageV: number
): MpptEvaluation {
  const { mpptIndex } = channel;
  const maxStringsLimit = getMpptStringsLimit(inverter, mpptIndex);
  const maxImpLimitA = getMpptMaxImpA(inverter, mpptIndex);
  const maxIscLimitA = getMpptMaxIscA(inverter, mpptIndex);

  const stringPanels = resolveChannelStringPanels(channel);
  const activeStrings = stringPanels.filter((n) => n > 0);
  const activeCount = activeStrings.length;
  const totalPanels = activeStrings.reduce((sum, n) => sum + n, 0);
  const totalPowerW = totalPanels * panel.pmaxW;

  if (activeCount <= 0 || totalPanels <= 0) {
    return {
      mpptIndex,
      stringsCount: 0,
      panelsPerString: channel.panelsPerString,
      stringPanels,
      totalPanels: 0,
      totalPowerW: 0,
      vocColdV: 0,
      vocStcV: 0,
      vmpHotV: 0,
      vmpStcV: 0,
      vmpColdV: 0,
      totalImpA: 0,
      totalIscA: 0,
      maxStringsLimit,
      maxImpLimitA,
      maxIscLimitA,
      severity: 'unused',
      issues: [],
    };
  }

  const minSeries = Math.min(...activeStrings);
  const maxSeries = Math.max(...activeStrings);

  const vocColdV = maxSeries * panelVocColdV;
  const vocStcV = maxSeries * panel.vocV;
  const vmpHotV = minSeries * panelVmpHotV;
  const vmpStcV = minSeries * panel.vmpV;
  const vmpColdV = maxSeries * panelVmpColdV;
  const totalImpA = activeCount * panel.impA;
  const totalIscA = activeCount * panel.iscA;

  const issues: MpptEvaluation['issues'] = [];

  if (vocColdV > effectiveMaxDcVoltageV) {
    issues.push({
      code: 'OVERVOLTAGE_VOC',
      level: 'danger',
      messageEn: `Cold Voc (${vocColdV.toFixed(1)}V) exceeds safe limit (${effectiveMaxDcVoltageV.toFixed(0)}V). Reduce panels in series.`,
      messageMy: `အေးချိန် Voc (${vocColdV.toFixed(1)}V) သည် Inverter ခံနိုင်ရည် (${effectiveMaxDcVoltageV.toFixed(0)}V) ထက် ကျော်နေပါသည်။ Solar ချပ်ရေ လျှော့ပါ။`,
      messageZh: `低温 Voc (${vocColdV.toFixed(1)}V) 超过逆变器安全上限 (${effectiveMaxDcVoltageV.toFixed(0)}V)，请减少串联组件数量。`,
    });
  }

  if (activeCount > maxStringsLimit) {
    issues.push({
      code: 'TOO_MANY_STRINGS',
      level: 'danger',
      messageEn: `Active strings (${activeCount}S) exceed MPPT ${mpptIndex} input limit (${maxStringsLimit}S). Reduce strings on this channel.`,
      messageMy: `ချိတ်ထားသော String (${activeCount}S) သည် MPPT ${mpptIndex} လက်ခံနိုင်သည့် (${maxStringsLimit}S) ထက် ကျော်နေပါသည်။ String အရေအတွက် လျှော့ပါ။`,
      messageZh: `当前组串数量 (${activeCount}S) 超过 MPPT ${mpptIndex} 最大输入路数 (${maxStringsLimit}S)，请减少该通道组串。`,
    });
  }

  if (totalIscA > maxIscLimitA) {
    issues.push({
      code: 'OVERCURRENT_ISC',
      level: 'danger',
      messageEn: `Short-circuit current Isc (${totalIscA.toFixed(1)}A) exceeds MPPT ${mpptIndex} limit (${maxIscLimitA}A).`,
      messageMy: `Isc လျှပ်စီး (${totalIscA.toFixed(1)}A) သည် MPPT ${mpptIndex} ခံနိုင်ရည် (${maxIscLimitA}A) ထက် ကျော်နေပါသည်။`,
      messageZh: `短路电流 Isc (${totalIscA.toFixed(1)}A) 超过 MPPT ${mpptIndex} 上限 (${maxIscLimitA}A)。`,
    });
  }

  if (vmpHotV < inverter.mpptMinV) {
    issues.push({
      code: 'BELOW_MPPT_HOT',
      level: 'warning',
      messageEn: `Hot-weather Vmp (${vmpHotV.toFixed(1)}V) drops below MPPT Min (${inverter.mpptMinV}V). Add more panels.`,
      messageMy: `အပူချိန်မြင့်ချိန် Vmp (${vmpHotV.toFixed(1)}V) သည် MPPT Min (${inverter.mpptMinV}V) အောက် ကျဆင်းနိုင်ပါသည်။`,
      messageZh: `高温工作电压 Vmp (${vmpHotV.toFixed(1)}V) 低于 MPPT 最低电压 (${inverter.mpptMinV}V)，请增加组件数量。`,
    });
  }

  if (vmpColdV > inverter.mpptMaxV && vocColdV <= effectiveMaxDcVoltageV) {
    issues.push({
      code: 'ABOVE_MPPT_COLD',
      level: 'warning',
      messageEn: `Cold Vmp (${vmpColdV.toFixed(1)}V) rises above MPPT Max (${inverter.mpptMaxV}V); tracking efficiency drops.`,
      messageMy: `အေးချိန် Vmp (${vmpColdV.toFixed(1)}V) သည် MPPT Max (${inverter.mpptMaxV}V) ထက် မြင့်နေ၍ စွမ်းဆောင်ရည် လျော့နိုင်ပါသည်။`,
      messageZh: `低温工作电压 Vmp (${vmpColdV.toFixed(1)}V) 高于 MPPT 最高电压 (${inverter.mpptMaxV}V)，追踪效率将下降。`,
    });
  }

  if (totalImpA > maxImpLimitA && totalIscA <= maxIscLimitA) {
    issues.push({
      code: 'CLIPPING_IMP',
      level: 'warning',
      messageEn: `Operating Imp (${totalImpA.toFixed(1)}A) exceeds MPPT ${mpptIndex} max usable (${maxImpLimitA}A); current clipping will occur.`,
      messageMy: `Imp (${totalImpA.toFixed(1)}A) သည် MPPT ${mpptIndex} လက်ခံနိုင်သည့် (${maxImpLimitA}A) ထက် များနေ၍ Amp ကန့်သတ်ခံရပါမည်။`,
      messageZh: `工作电流 Imp (${totalImpA.toFixed(1)}A) 超过 MPPT ${mpptIndex} 最大可用电流 (${maxImpLimitA}A)，将发生限流削峰。`,
    });
  }

  if (new Set(activeStrings).size > 1) {
    const descEn = stringPanels
      .map((n, idx) => (n > 0 ? `${idx + 1}S:${n}` : null))
      .filter(Boolean)
      .join(', ');
    const descMy = stringPanels
      .map((n, idx) => (n > 0 ? `${idx + 1}S: ${n}ချပ်` : null))
      .filter(Boolean)
      .join('၊ ');
    const descZh = stringPanels
      .map((n, idx) => (n > 0 ? `${idx + 1}S: ${n}块` : null))
      .filter(Boolean)
      .join('，');
    issues.push({
      code: 'STRING_MISMATCH',
      level: 'warning',
      messageEn: `Parallel strings on MPPT ${mpptIndex} have unequal panel counts (${descEn}); string voltage mismatch causes efficiency loss.`,
      messageMy: `MPPT ${mpptIndex} ရှိ String များ (${descMy}) အချပ်ရေ မတူညီသဖြင့် ဗို့အားကွာဟပြီး Watt အနည်းငယ် လျော့နိုင်ပါသည်။`,
      messageZh: `MPPT ${mpptIndex} 并联组串组件数量不一致 (${descZh})；组串电压不匹配会导致功率损失。`,
    });
  }

  let severity: ValidationSeverity = 'safe';
  if (issues.some((i) => i.level === 'danger')) {
    severity = 'danger';
  } else if (issues.some((i) => i.level === 'warning')) {
    severity = 'warning';
  }

  if (issues.length === 0) {
    issues.push({
      code: 'OK',
      level: 'safe',
      messageEn: 'Within safe Voc, MPPT window, and current limits.',
      messageMy: 'Voc, MPPT ဗို့အား နှင့် Amp အားလုံး စိတ်ချရသော အကန့်အသတ်အတွင်း ရှိပါသည်။',
      messageZh: 'Voc、MPPT 电压窗口及电流均在安全范围内。',
    });
  }

  return {
    mpptIndex,
    stringsCount: activeCount,
    panelsPerString: maxSeries,
    stringPanels,
    totalPanels,
    totalPowerW,
    vocColdV,
    vocStcV,
    vmpHotV,
    vmpStcV,
    vmpColdV,
    totalImpA,
    totalIscA,
    maxStringsLimit,
    maxImpLimitA,
    maxIscLimitA,
    severity,
    issues,
  };
}

export function calculateStringSizing(
  panel: SolarPanel,
  inverter: Inverter,
  climate: SiteClimate,
  mpptConfigs: MpptChannelConfig[]
): StringSizingSummary {
  const tCellColdC = climate.minAmbientTempC;
  const tCellHotC = climate.maxAmbientTempC + climate.cellTempRiseC;

  const panelVocColdV = calculateTempAdjustedVoltage(
    panel.vocV,
    panel.tempCoeffVocPct,
    tCellColdC
  );
  const panelVocHotV = calculateTempAdjustedVoltage(
    panel.vocV,
    panel.tempCoeffVocPct,
    tCellHotC
  );
  const panelVmpHotV = calculateTempAdjustedVoltage(
    panel.vmpV,
    panel.tempCoeffVmpPct,
    tCellHotC
  );
  const panelVmpColdV = calculateTempAdjustedVoltage(
    panel.vmpV,
    panel.tempCoeffVmpPct,
    tCellColdC
  );

  const effectiveMaxDcVoltageV =
    inverter.maxDcVoltageV * (1 - Math.max(0, climate.vocSafetyMarginPct) / 100);

  const minPanelsByMppt =
    panelVmpHotV > 0 ? Math.max(1, Math.ceil(inverter.mpptMinV / panelVmpHotV)) : 1;
  const minPanelsByStart =
    panelVocHotV > 0 ? Math.max(1, Math.ceil(inverter.startVoltageV / panelVocHotV)) : 1;
  const recommendedMinPanels = minPanelsByMppt;

  const maxPanelsByVoc =
    panelVocColdV > 0 ? Math.max(0, Math.floor(effectiveMaxDcVoltageV / panelVocColdV)) : 0;
  const maxPanelsByMppt =
    panelVmpColdV > 0 ? Math.max(0, Math.floor(inverter.mpptMaxV / panelVmpColdV)) : 0;
  const recommendedMaxPanels = Math.min(maxPanelsByVoc, maxPanelsByMppt);

  const isRangeValid = recommendedMinPanels <= maxPanelsByVoc && maxPanelsByVoc >= 1;

  const targetByNominal =
    panel.vmpV > 0 ? Math.round(inverter.nominalDcVoltageV / panel.vmpV) : recommendedMinPanels;
  let optimalPanelsPerString = targetByNominal;
  if (recommendedMaxPanels >= recommendedMinPanels) {
    optimalPanelsPerString = Math.min(
      recommendedMaxPanels,
      Math.max(recommendedMinPanels, targetByNominal)
    );
  } else if (maxPanelsByVoc >= 1) {
    optimalPanelsPerString = Math.min(maxPanelsByVoc, Math.max(1, targetByNominal));
  } else {
    optimalPanelsPerString = 0;
  }

  const mpptEvaluations = mpptConfigs.map((cfg) =>
    evaluateMpptChannel(
      cfg,
      panel,
      inverter,
      panelVocColdV,
      panelVmpHotV,
      panelVmpColdV,
      effectiveMaxDcVoltageV
    )
  );

  const totalPanels = mpptEvaluations.reduce((sum, e) => sum + e.totalPanels, 0);
  const totalDcPowerW = mpptEvaluations.reduce((sum, e) => sum + e.totalPowerW, 0);
  const dcAcRatio = inverter.acPowerKw > 0 ? totalDcPowerW / (inverter.acPowerKw * 1000) : 0;
  const exceedsMaxDcPower = totalDcPowerW > inverter.maxDcPowerW;

  // Max safe panels per inverter summing each MPPT's individual string & Isc limits
  let safeStringsTotal = 0;
  for (let i = 1; i <= inverter.mpptCount; i++) {
    const chStrings = getMpptStringsLimit(inverter, i);
    const chMaxIsc = getMpptMaxIscA(inverter, i);
    if (panel.iscA <= 0) {
      safeStringsTotal += chStrings;
    } else if (panel.iscA <= chMaxIsc) {
      safeStringsTotal += Math.min(chStrings, Math.floor(chMaxIsc / panel.iscA));
    }
  }
  const maxBySeriesAndStrings = safeStringsTotal * maxPanelsByVoc;
  const maxByPower = panel.pmaxW > 0 ? Math.floor(inverter.maxDcPowerW / panel.pmaxW) : 0;
  const maxRecommendedPanelsPerInverter = Math.min(maxBySeriesAndStrings, maxByPower);

  const excessPanels = Math.max(0, totalPanels - maxByPower);
  const excessWatts = Math.max(0, totalDcPowerW - inverter.maxDcPowerW);

  const finalMpptEvaluations: MpptEvaluation[] = exceedsMaxDcPower
    ? mpptEvaluations.map((ev): MpptEvaluation => {
        if (ev.severity === 'unused') return ev;
        const filteredIssues = ev.issues.filter((issue) => issue.code !== 'OK');
        filteredIssues.push({
          code: 'EXCEEDS_MAX_DC_POWER',
          level: 'warning',
          messageEn: `Total inverter input (${totalPanels} panels · ${totalDcPowerW.toLocaleString()}W) exceeds max limit (${maxByPower} panels · ${inverter.maxDcPowerW.toLocaleString()}W) by +${excessPanels} panel${excessPanels === 1 ? '' : 's'} (+${excessWatts.toLocaleString()}W). Power clipping may occur.`,
          messageMy: `စုစုပေါင်း Solar (${totalPanels} ချပ် · ${totalDcPowerW.toLocaleString()}W) သည် Inverter အများဆုံးခံနိုင်ရည် (${maxByPower} ချပ် · ${inverter.maxDcPowerW.toLocaleString()}W) ထက် +${excessPanels} ချပ် (+${excessWatts.toLocaleString()}W) ကျော်နေပါသည်။ နေရောင်ပြင်းချိန် Watt ကန့်သတ် (Clipping) ဖြစ်နိုင်ပါသည်။`,
          messageZh: `总输入组件 (${totalPanels} 块 · ${totalDcPowerW.toLocaleString()}W) 超出逆变器上限 (${maxByPower} 块 · ${inverter.maxDcPowerW.toLocaleString()}W) 约 +${excessPanels} 块 (+${excessWatts.toLocaleString()}W)，强光时段可能发生削峰限功率。`,
        });
        return {
          ...ev,
          severity: ev.severity === 'danger' ? 'danger' : 'warning',
          issues: filteredIssues,
        };
      })
    : mpptEvaluations;

  const activeEvals = finalMpptEvaluations.filter((e) => e.severity !== 'unused');
  let overallSeverity: ValidationSeverity = 'unused';
  if (activeEvals.some((e) => e.severity === 'danger')) {
    overallSeverity = 'danger';
  } else if (activeEvals.some((e) => e.severity === 'warning') || exceedsMaxDcPower) {
    overallSeverity = 'warning';
  } else if (activeEvals.length > 0) {
    overallSeverity = 'safe';
  }

  return {
    panelVocColdV,
    panelVocHotV,
    panelVmpHotV,
    panelVmpColdV,
    tCellHotC,
    tCellColdC,
    effectiveMaxDcVoltageV,
    minPanelsByMppt,
    minPanelsByStart,
    recommendedMinPanels,
    maxPanelsByMppt,
    maxPanelsByVoc,
    recommendedMaxPanels,
    optimalPanelsPerString,
    isRangeValid,
    mpptEvaluations: finalMpptEvaluations,
    totalPanels,
    totalDcPowerW,
    dcAcRatio,
    maxRecommendedPanelsPerInverter,
    overallSeverity,
    exceedsMaxDcPower,
  };
}

export interface AutoStringResult {
  configs: MpptChannelConfig[];
  totalPanels: number;
  maxSafeTotalPanels: number;
  status:
    | 'ok'
    | 'incompatible'
    | 'capped_by_power'
    | 'capped_by_voltage'
    | 'below_min_string';
}

function emptyMpptConfigs(mpptCount: number): MpptChannelConfig[] {
  return Array.from({ length: mpptCount }, (_, idx) => ({
    mpptIndex: idx + 1,
    stringsCount: 0,
    panelsPerString: 0,
    stringPanels: [],
  }));
}

function distributeTotalAcrossActiveSlots(
  activeSlots: Array<{ mpptIndex: number }>,
  targetTotal: number,
  minPerString: number,
  maxPerString: number
): number[] | null {
  const k = activeSlots.length;
  if (k === 0) return null;
  if (targetTotal < k * minPerString || targetTotal > k * maxPerString) return null;

  const base = Math.floor(targetTotal / k);
  let rem = targetTotal - base * k;
  const counts = new Array<number>(k).fill(base);

  // Group slot indices by MPPT so parallel strings on the same MPPT stay equal length
  const groupsMap = new Map<number, number[]>();
  activeSlots.forEach((slot, idx) => {
    const arr = groupsMap.get(slot.mpptIndex) || [];
    arr.push(idx);
    groupsMap.set(slot.mpptIndex, arr);
  });

  const groups = Array.from(groupsMap.values());
  const multiGroups = groups.filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
  const singleGroups = groups.filter((g) => g.length === 1);

  if (rem > 0) {
    // Prefer assigning full group increments to parallel MPPTs first (prevents mismatch)
    for (const group of multiGroups) {
      if (rem >= group.length && base + 1 <= maxPerString) {
        for (const idx of group) counts[idx] += 1;
        rem -= group.length;
      }
    }
    // Fill leftover single panels into single-string MPPTs
    for (const group of singleGroups) {
      if (rem <= 0) break;
      const idx = group[0];
      if (counts[idx] + 1 <= maxPerString) {
        counts[idx] += 1;
        rem -= 1;
      }
    }
    // If still unallocated (odd remainder on all-parallel MPPTs), spread only if no better k exists
    if (rem > 0) {
      return null;
    }
  }

  return counts;
}

export function buildSmartAutoMpptConfigs(
  panel: SolarPanel,
  inverter: Inverter,
  climate: SiteClimate,
  desiredTotalPanels?: number
): AutoStringResult {
  const tCellColdC = climate.minAmbientTempC;
  const tCellHotC = climate.maxAmbientTempC + climate.cellTempRiseC;
  const panelVocColdV = calculateTempAdjustedVoltage(panel.vocV, panel.tempCoeffVocPct, tCellColdC);
  const panelVmpHotV = calculateTempAdjustedVoltage(panel.vmpV, panel.tempCoeffVmpPct, tCellHotC);
  const panelVmpColdV = calculateTempAdjustedVoltage(panel.vmpV, panel.tempCoeffVmpPct, tCellColdC);
  const effectiveMaxDc = inverter.maxDcVoltageV * (1 - Math.max(0, climate.vocSafetyMarginPct) / 100);

  if (panel.pmaxW <= 0 || panelVocColdV <= 0 || panelVmpHotV <= 0 || inverter.mpptCount <= 0) {
    return {
      configs: emptyMpptConfigs(Math.max(0, inverter.mpptCount)),
      totalPanels: 0,
      maxSafeTotalPanels: 0,
      status: 'incompatible',
    };
  }

  const minP = Math.max(1, Math.ceil(inverter.mpptMinV / panelVmpHotV));
  const maxVocP = Math.floor(effectiveMaxDc / panelVocColdV);
  const maxMpptP = panelVmpColdV > 0 ? Math.floor(inverter.mpptMaxV / panelVmpColdV) : maxVocP;
  const safeMaxP =
    maxVocP >= 1
      ? maxMpptP >= minP
        ? Math.min(maxVocP, maxMpptP)
        : maxVocP
      : 0;

  if (safeMaxP < 1 || minP > maxVocP) {
    return {
      configs: emptyMpptConfigs(inverter.mpptCount),
      totalPanels: 0,
      maxSafeTotalPanels: 0,
      status: 'incompatible',
    };
  }

  // Collect safe string slots per MPPT (strictly respecting Isc & Imp limits; fallback to Isc if Imp < 1 panel)
  const channelSafeStrings = new Map<number, number>();
  let totalImpSafe = 0;
  for (let i = 1; i <= inverter.mpptCount; i++) {
    const chLimit = getMpptStringsLimit(inverter, i);
    const chMaxIsc = getMpptMaxIscA(inverter, i);
    const chMaxImp = getMpptMaxImpA(inverter, i);
    const safeByIsc = panel.iscA > 0 ? Math.min(chLimit, Math.floor(chMaxIsc / panel.iscA)) : chLimit;
    const safeByImp = panel.impA > 0 ? Math.min(chLimit, Math.floor(chMaxImp / panel.impA)) : chLimit;
    const chSafe = Math.min(safeByIsc, safeByImp);
    channelSafeStrings.set(i, chSafe);
    totalImpSafe += chSafe;
  }

  if (totalImpSafe === 0) {
    for (let i = 1; i <= inverter.mpptCount; i++) {
      const chLimit = getMpptStringsLimit(inverter, i);
      const chMaxIsc = getMpptMaxIscA(inverter, i);
      const safeByIsc = panel.iscA > 0 ? Math.min(chLimit, Math.floor(chMaxIsc / panel.iscA)) : chLimit;
      channelSafeStrings.set(i, safeByIsc);
    }
  }

  // Round-robin ordering: fill 1S on every MPPT first before stacking 2S parallel strings
  const maxStringsPerAnyMppt = Math.max(...Array.from(channelSafeStrings.values()), 0);
  const slots: Array<{ mpptIndex: number; round: number }> = [];
  for (let round = 1; round <= maxStringsPerAnyMppt; round++) {
    for (let i = 1; i <= inverter.mpptCount; i++) {
      if ((channelSafeStrings.get(i) ?? 0) >= round) {
        slots.push({ mpptIndex: i, round });
      }
    }
  }

  if (slots.length === 0) {
    return {
      configs: emptyMpptConfigs(inverter.mpptCount),
      totalPanels: 0,
      maxSafeTotalPanels: 0,
      status: 'incompatible',
    };
  }

  const maxByPower = Math.floor(inverter.maxDcPowerW / panel.pmaxW);
  const maxByVoltageAndStrings = slots.length * safeMaxP;
  const maxSafeTotalPanels = Math.min(maxByPower, maxByVoltageAndStrings);

  if (maxSafeTotalPanels < 1) {
    return {
      configs: emptyMpptConfigs(inverter.mpptCount),
      totalPanels: 0,
      maxSafeTotalPanels: 0,
      status: 'incompatible',
    };
  }

  const buildConfigsFromCounts = (
    activeSlots: Array<{ mpptIndex: number }>,
    counts: number[]
  ): MpptChannelConfig[] => {
    const byMppt = new Map<number, number[]>();
    for (let i = 1; i <= inverter.mpptCount; i++) {
      byMppt.set(i, []);
    }
    activeSlots.forEach((slot, idx) => {
      const n = counts[idx] ?? 0;
      if (n > 0) {
        const list = byMppt.get(slot.mpptIndex) || [];
        list.push(n);
        byMppt.set(slot.mpptIndex, list);
      }
    });
    return Array.from({ length: inverter.mpptCount }, (_, idx) => {
      const mpptIndex = idx + 1;
      const list = byMppt.get(mpptIndex) || [];
      return {
        mpptIndex,
        stringsCount: list.length,
        panelsPerString: list.length > 0 ? Math.max(...list) : 0,
        stringPanels: list,
      };
    });
  };

  let status: AutoStringResult['status'] = 'ok';
  let targetTotal = maxSafeTotalPanels;

  if (typeof desiredTotalPanels === 'number' && !Number.isNaN(desiredTotalPanels)) {
    const requested = Math.max(0, Math.round(desiredTotalPanels));
    if (requested === 0) {
      return {
        configs: emptyMpptConfigs(inverter.mpptCount),
        totalPanels: 0,
        maxSafeTotalPanels,
        status: 'ok',
      };
    }
    if (requested > maxSafeTotalPanels) {
      targetTotal = maxSafeTotalPanels;
      status = maxByPower <= maxByVoltageAndStrings ? 'capped_by_power' : 'capped_by_voltage';
    } else if (requested < minP) {
      const firstMppt = slots[0].mpptIndex;
      const configs = emptyMpptConfigs(inverter.mpptCount);
      configs[firstMppt - 1] = {
        mpptIndex: firstMppt,
        stringsCount: 1,
        panelsPerString: requested,
        stringPanels: [requested],
      };
      return {
        configs,
        totalPanels: requested,
        maxSafeTotalPanels,
        status: 'below_min_string',
      };
    } else {
      targetTotal = requested;
    }
  }

  // First try exact targetTotal with zero parallel mismatch across the largest possible k
  for (let tryTotal = targetTotal; tryTotal >= minP; tryTotal--) {
    for (let k = slots.length; k >= 1; k--) {
      const activeSlots = slots.slice(0, k);
      const counts = distributeTotalAcrossActiveSlots(activeSlots, tryTotal, minP, safeMaxP);
      if (counts) {
        return {
          configs: buildConfigsFromCounts(activeSlots, counts),
          totalPanels: tryTotal,
          maxSafeTotalPanels,
          status,
        };
      }
    }
  }

  // Final fallback (e.g., all-parallel MPPTs with an odd target): allow 1-panel difference safely
  const fallbackK = Math.max(1, Math.min(slots.length, Math.ceil(targetTotal / safeMaxP)));
  const fallbackSlots = slots.slice(0, fallbackK);
  const base = Math.floor(targetTotal / fallbackK);
  let rem = targetTotal - base * fallbackK;
  const fallbackCounts = new Array<number>(fallbackK).fill(base);
  for (let i = 0; i < fallbackK && rem > 0; i++) {
    if (fallbackCounts[i] < safeMaxP) {
      fallbackCounts[i] += 1;
      rem -= 1;
    }
  }
  const actualTotal = fallbackCounts.reduce((acc, n) => acc + n, 0);
  return {
    configs: buildConfigsFromCounts(fallbackSlots, fallbackCounts),
    totalPanels: actualTotal,
    maxSafeTotalPanels,
    status,
  };
}

export function buildAutoMpptConfigs(
  panel: SolarPanel,
  inverter: Inverter,
  climate: SiteClimate
): MpptChannelConfig[] {
  return buildSmartAutoMpptConfigs(panel, inverter, climate).configs;
}
