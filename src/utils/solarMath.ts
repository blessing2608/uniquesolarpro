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
  const vocStcV = minSeries * panel.vocV;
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

  const minPanelsByMppt = Math.max(1, Math.ceil(inverter.mpptMinV / panelVmpHotV));
  const minPanelsByStart = Math.max(1, Math.ceil(inverter.startVoltageV / panelVocHotV));
  const recommendedMinPanels = minPanelsByMppt;

  const maxPanelsByVoc = Math.max(0, Math.floor(effectiveMaxDcVoltageV / panelVocColdV));
  const maxPanelsByMppt = Math.max(0, Math.floor(inverter.mpptMaxV / panelVmpColdV));
  const recommendedMaxPanels = Math.min(maxPanelsByVoc, maxPanelsByMppt);

  const isRangeValid = recommendedMinPanels <= maxPanelsByVoc && maxPanelsByVoc >= 1;

  const targetByNominal = Math.round(inverter.nominalDcVoltageV / panel.vmpV);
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
    if (panel.iscA <= chMaxIsc) {
      safeStringsTotal += Math.min(chStrings, Math.floor(chMaxIsc / panel.iscA));
    }
  }
  const maxBySeriesAndStrings = safeStringsTotal * maxPanelsByVoc;
  const maxByPower = Math.floor(inverter.maxDcPowerW / panel.pmaxW);
  const maxRecommendedPanelsPerInverter = Math.min(maxBySeriesAndStrings, maxByPower);

  const activeEvals = mpptEvaluations.filter((e) => e.severity !== 'unused');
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
    mpptEvaluations,
    totalPanels,
    totalDcPowerW,
    dcAcRatio,
    maxRecommendedPanelsPerInverter,
    overallSeverity,
    exceedsMaxDcPower,
  };
}

export function buildAutoMpptConfigs(
  panel: SolarPanel,
  inverter: Inverter,
  climate: SiteClimate
): MpptChannelConfig[] {
  const tCellColdC = climate.minAmbientTempC;
  const tCellHotC = climate.maxAmbientTempC + climate.cellTempRiseC;
  const panelVocColdV = calculateTempAdjustedVoltage(panel.vocV, panel.tempCoeffVocPct, tCellColdC);
  const panelVocHotV = calculateTempAdjustedVoltage(panel.vocV, panel.tempCoeffVocPct, tCellHotC);
  const panelVmpHotV = calculateTempAdjustedVoltage(panel.vmpV, panel.tempCoeffVmpPct, tCellHotC);
  const panelVmpColdV = calculateTempAdjustedVoltage(panel.vmpV, panel.tempCoeffVmpPct, tCellColdC);
  const effectiveMaxDc = inverter.maxDcVoltageV * (1 - Math.max(0, climate.vocSafetyMarginPct) / 100);

  const minP = Math.max(
    Math.ceil(inverter.mpptMinV / panelVmpHotV),
    1
  );
  const maxVocP = Math.max(1, Math.floor(effectiveMaxDc / panelVocColdV));
  const maxMpptP = Math.max(1, Math.floor(inverter.mpptMaxV / panelVmpColdV));
  const recMaxP = Math.min(maxVocP, maxMpptP);
  const target = Math.round(inverter.nominalDcVoltageV / panel.vmpV);
  const panelsPerString =
    recMaxP >= minP
      ? Math.min(recMaxP, Math.max(minP, target))
      : Math.min(maxVocP, Math.max(1, target));

  let remainingPowerBudget = inverter.maxDcPowerW;
  const configs: MpptChannelConfig[] = [];

  for (let i = 1; i <= inverter.mpptCount; i++) {
    const chStringLimit = getMpptStringsLimit(inverter, i);
    const chMaxImp = getMpptMaxImpA(inverter, i);
    const chMaxSafeStrings = Math.max(
      1,
      Math.min(chStringLimit, Math.floor(chMaxImp / panel.impA) || 1)
    );

    let stringsCount = 0;
    for (let s = chMaxSafeStrings; s >= 1; s--) {
      if (s * panelsPerString * panel.pmaxW <= remainingPowerBudget + panel.pmaxW * 0.5) {
        stringsCount = s;
        break;
      }
    }
    if (i === 1 && stringsCount === 0) {
      stringsCount = 1;
    }
    remainingPowerBudget -= stringsCount * panelsPerString * panel.pmaxW;
    configs.push({
      mpptIndex: i,
      stringsCount,
      panelsPerString,
      stringPanels: Array.from({ length: stringsCount }, () => panelsPerString),
    });
  }

  return configs;
}
