import { Inverter, SiteClimate, SolarPanel, StringSizingSummary } from '../types/solar';
import { formatMpptSpecList } from './solarMath';

export const SOLAR_CSV_HEADERS = [
  'manufacturer',
  'model',
  'pmax_w',
  'voc_v',
  'vmp_v',
  'isc_a',
  'imp_a',
  'temp_coeff_voc_pct',
  'temp_coeff_vmp_pct',
  'temp_coeff_pmax_pct',
  'cell_type',
] as const;

export const INVERTER_CSV_HEADERS = [
  'manufacturer',
  'model',
  'ac_power_kw',
  'max_dc_power_w',
  'max_dc_voltage_v',
  'start_voltage_v',
  'mppt_min_v',
  'mppt_max_v',
  'nominal_dc_voltage_v',
  'mppt_count',
  'strings_per_mppt',
  'max_imp_per_mppt_a',
  'max_isc_per_mppt_a',
  'phase',
] as const;

function escapeCsvCell(value: string | number | undefined): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (ch === '\n') {
        currentRow.push(currentCell.trim());
        if (currentRow.some((cell) => cell !== '')) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell !== '')) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

function parseNumber(val: string | undefined, fieldName: string, rowNum: number): number {
  if (val === undefined || val === '') {
    throw new Error(`Row ${rowNum}: Missing required number for "${fieldName}".`);
  }
  const num = Number(val);
  if (Number.isNaN(num)) {
    throw new Error(`Row ${rowNum}: Invalid number "${val}" for "${fieldName}".`);
  }
  return num;
}

export function parsePerMpptSpec(
  raw: string | undefined,
  mpptCount: number,
  options: { integer?: boolean; min: number; max: number; fieldName: string }
): { scalar: number; list?: number[] } {
  const text = (raw || '').trim();
  if (!text) {
    throw new Error(`Missing required value for "${options.fieldName}".`);
  }
  const tokens = text
    .split(/[,+/;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    throw new Error(`Invalid value "${text}" for "${options.fieldName}".`);
  }

  const parsed = tokens.map((tok) => {
    const n = Number(tok);
    if (Number.isNaN(n)) {
      throw new Error(`Invalid number "${tok}" in "${options.fieldName}".`);
    }
    const clamped = Math.max(options.min, Math.min(options.max, options.integer ? Math.round(n) : n));
    return clamped;
  });

  if (parsed.length === 1) {
    return { scalar: parsed[0] };
  }

  const normalized = Array.from({ length: mpptCount }, (_, idx) =>
    parsed[idx] !== undefined ? parsed[idx] : parsed[parsed.length - 1]
  );
  const allSame = normalized.every((v) => v === normalized[0]);
  return {
    scalar: Math.max(...normalized),
    list: allSame ? undefined : normalized,
  };
}

export function parseSolarPanelsCsv(csvText: string): {
  panels: SolarPanel[];
  errors: string[];
} {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      panels: [],
      errors: ['CSV must include a header row and at least one solar panel data row.'],
    };
  }

  const headers = rows[0].map(normalizeHeader);
  const colIndex = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxManufacturer = colIndex(['manufacturer', 'brand', 'make']);
  const idxModel = colIndex(['model', 'name', 'panel_model']);
  const idxPmax = colIndex(['pmax_w', 'pmax', 'watt', 'watts', 'power_w']);
  const idxVoc = colIndex(['voc_v', 'voc']);
  const idxVmp = colIndex(['vmp_v', 'vmp', 'vmpp_v', 'vmpp']);
  const idxIsc = colIndex(['isc_a', 'isc']);
  const idxImp = colIndex(['imp_a', 'imp', 'impp_a', 'impp']);
  const idxTcVoc = colIndex(['temp_coeff_voc_pct', 'temp_coeff_voc', 'tc_voc', 'beta_voc']);
  const idxTcVmp = colIndex(['temp_coeff_vmp_pct', 'temp_coeff_vmp', 'tc_vmp', 'beta_vmp']);
  const idxTcPmax = colIndex(['temp_coeff_pmax_pct', 'temp_coeff_pmax', 'tc_pmax', 'gamma_pmax']);
  const idxCell = colIndex(['cell_type', 'type', 'technology']);

  const missing: string[] = [];
  if (idxModel === -1) missing.push('model');
  if (idxPmax === -1) missing.push('pmax_w');
  if (idxVoc === -1) missing.push('voc_v');
  if (idxVmp === -1) missing.push('vmp_v');
  if (idxIsc === -1) missing.push('isc_a');
  if (idxImp === -1) missing.push('imp_a');
  if (idxTcVoc === -1) missing.push('temp_coeff_voc_pct');

  if (missing.length > 0) {
    return {
      panels: [],
      errors: [`Missing required CSV columns: ${missing.join(', ')}`],
    };
  }

  const panels: SolarPanel[] = [];
  const errors: string[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    try {
      const manufacturer = idxManufacturer !== -1 ? row[idxManufacturer] || 'Custom' : 'Custom';
      const model = row[idxModel];
      if (!model) throw new Error(`Row ${r + 1}: Missing panel model name.`);

      const pmaxW = parseNumber(row[idxPmax], 'pmax_w', r + 1);
      const vocV = parseNumber(row[idxVoc], 'voc_v', r + 1);
      const vmpV = parseNumber(row[idxVmp], 'vmp_v', r + 1);
      const iscA = parseNumber(row[idxIsc], 'isc_a', r + 1);
      const impA = parseNumber(row[idxImp], 'imp_a', r + 1);
      let tempCoeffVocPct = parseNumber(row[idxTcVoc], 'temp_coeff_voc_pct', r + 1);
      if (tempCoeffVocPct > 0) tempCoeffVocPct = -tempCoeffVocPct;

      let tempCoeffPmaxPct =
        idxTcPmax !== -1 && row[idxTcPmax] !== '' && row[idxTcPmax] !== undefined
          ? Number(row[idxTcPmax])
          : -0.3;
      if (Number.isNaN(tempCoeffPmaxPct)) tempCoeffPmaxPct = -0.3;
      if (tempCoeffPmaxPct > 0) tempCoeffPmaxPct = -tempCoeffPmaxPct;

      let tempCoeffVmpPct =
        idxTcVmp !== -1 && row[idxTcVmp] !== '' && row[idxTcVmp] !== undefined
          ? Number(row[idxTcVmp])
          : tempCoeffPmaxPct;
      if (Number.isNaN(tempCoeffVmpPct)) tempCoeffVmpPct = -0.34;
      if (tempCoeffVmpPct > 0) tempCoeffVmpPct = -tempCoeffVmpPct;

      const cellType = idxCell !== -1 && row[idxCell] ? row[idxCell] : 'Mono-Si';

      panels.push({
        id: `panel-csv-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
        manufacturer,
        model,
        pmaxW,
        vocV,
        vmpV,
        iscA,
        impA,
        tempCoeffVocPct,
        tempCoeffVmpPct,
        tempCoeffPmaxPct,
        cellType,
      });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : `Row ${r + 1}: Invalid row.`);
    }
  }

  return { panels, errors };
}

export function parseInvertersCsv(csvText: string): {
  inverters: Inverter[];
  errors: string[];
} {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      inverters: [],
      errors: ['CSV must include a header row and at least one inverter data row.'],
    };
  }

  const headers = rows[0].map(normalizeHeader);
  const colIndex = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxManufacturer = colIndex(['manufacturer', 'brand', 'make']);
  const idxModel = colIndex(['model', 'name', 'inverter_model']);
  const idxAcKw = colIndex(['ac_power_kw', 'ac_kw', 'rated_power_kw', 'power_kw']);
  const idxMaxDcW = colIndex(['max_dc_power_w', 'max_pv_power_w', 'max_dc_w']);
  const idxMaxDcV = colIndex(['max_dc_voltage_v', 'max_input_voltage_v', 'max_voc_v', 'vmax_v']);
  const idxStartV = colIndex(['start_voltage_v', 'rated_pv_voltage_v', 'rated_pv_voltage', 'vstart_v', 'startup_v']);
  const idxMpptMin = colIndex(['mppt_min_v', 'mppt_voltage_min_v', 'vmin_mppt']);
  const idxMpptMax = colIndex(['mppt_max_v', 'mppt_voltage_max_v', 'vmax_mppt']);
  const idxNominalDc = colIndex(['nominal_dc_voltage_v', 'nominal_v', 'vnom_v']);
  const idxMpptCount = colIndex(['mppt_count', 'mppts', 'num_mppt']);
  const idxStringsPerMppt = colIndex(['strings_per_mppt', 'inputs_per_mppt', 'strings']);
  const idxMaxImp = colIndex(['max_imp_per_mppt_a', 'max_input_current_a', 'max_imp_a']);
  const idxMaxIsc = colIndex(['max_isc_per_mppt_a', 'max_isc_a', 'max_short_circuit_a']);
  const idxPhase = colIndex(['phase', 'ac_phase']);

  const missing: string[] = [];
  if (idxModel === -1) missing.push('model');
  if (idxAcKw === -1) missing.push('ac_power_kw');
  if (idxMaxDcV === -1) missing.push('max_dc_voltage_v');
  if (idxMpptMin === -1) missing.push('mppt_min_v');
  if (idxMpptMax === -1) missing.push('mppt_max_v');
  if (idxMpptCount === -1) missing.push('mppt_count');
  if (idxMaxImp === -1) missing.push('max_imp_per_mppt_a');

  if (missing.length > 0) {
    return {
      inverters: [],
      errors: [`Missing required CSV columns: ${missing.join(', ')}`],
    };
  }

  const inverters: Inverter[] = [];
  const errors: string[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    try {
      const manufacturer = idxManufacturer !== -1 ? row[idxManufacturer] || 'Custom' : 'Custom';
      const model = row[idxModel];
      if (!model) throw new Error(`Row ${r + 1}: Missing inverter model name.`);

      const acPowerKw = parseNumber(row[idxAcKw], 'ac_power_kw', r + 1);
      const maxDcPowerW =
        idxMaxDcW !== -1 && row[idxMaxDcW]
          ? parseNumber(row[idxMaxDcW], 'max_dc_power_w', r + 1)
          : Math.round(acPowerKw * 1500);
      const maxDcVoltageV = parseNumber(row[idxMaxDcV], 'max_dc_voltage_v', r + 1);
      const mpptMinV = parseNumber(row[idxMpptMin], 'mppt_min_v', r + 1);
      const mpptMaxV = parseNumber(row[idxMpptMax], 'mppt_max_v', r + 1);
      const startVoltageV =
        idxStartV !== -1 && row[idxStartV]
          ? parseNumber(row[idxStartV], 'start_voltage_v', r + 1)
          : mpptMinV;
      const nominalDcVoltageV =
        idxNominalDc !== -1 && row[idxNominalDc]
          ? parseNumber(row[idxNominalDc], 'nominal_dc_voltage_v', r + 1)
          : Math.round((mpptMinV + mpptMaxV) / 2);
      const mpptCount = Math.max(1, Math.min(64, Math.round(parseNumber(row[idxMpptCount], 'mppt_count', r + 1))));

      const stringsSpec =
        idxStringsPerMppt !== -1 && row[idxStringsPerMppt]
          ? parsePerMpptSpec(row[idxStringsPerMppt], mpptCount, {
              integer: true,
              min: 1,
              max: 32,
              fieldName: 'strings_per_mppt',
            })
          : { scalar: 1 };

      const impSpec = parsePerMpptSpec(row[idxMaxImp], mpptCount, {
        integer: false,
        min: 0.1,
        max: 500,
        fieldName: 'max_imp_per_mppt_a',
      });

      const iscSpec =
        idxMaxIsc !== -1 && row[idxMaxIsc]
          ? parsePerMpptSpec(row[idxMaxIsc], mpptCount, {
              integer: false,
              min: 0.1,
              max: 600,
              fieldName: 'max_isc_per_mppt_a',
            })
          : {
              scalar: Math.round(impSpec.scalar * 1.25 * 10) / 10,
              list: impSpec.list?.map((v) => Math.round(v * 1.25 * 10) / 10),
            };

      const rawPhase = idxPhase !== -1 && row[idxPhase] ? row[idxPhase].toLowerCase() : '';
      const phase: Inverter['phase'] = rawPhase.includes('1')
        ? '1-Phase'
        : rawPhase.includes('grid')
          ? 'On Grid'
          : '3-Phase';

      inverters.push({
        id: `inv-csv-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
        manufacturer,
        model,
        acPowerKw,
        maxDcPowerW,
        maxDcVoltageV,
        startVoltageV,
        mpptMinV,
        mpptMaxV,
        nominalDcVoltageV,
        mpptCount,
        stringsPerMppt: stringsSpec.scalar,
        stringsPerMpptList: stringsSpec.list,
        maxImpPerMpptA: impSpec.scalar,
        maxImpPerMpptList: impSpec.list,
        maxIscPerMpptA: iscSpec.scalar,
        maxIscPerMpptList: iscSpec.list,
        phase,
      });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : `Row ${r + 1}: Invalid row.`);
    }
  }

  return { inverters, errors };
}

export function serializeSolarPanelsCsv(panels: SolarPanel[]): string {
  const lines = [SOLAR_CSV_HEADERS.join(',')];
  for (const p of panels) {
    lines.push(
      [
        escapeCsvCell(p.manufacturer),
        escapeCsvCell(p.model),
        escapeCsvCell(p.pmaxW),
        escapeCsvCell(p.vocV),
        escapeCsvCell(p.vmpV),
        escapeCsvCell(p.iscA),
        escapeCsvCell(p.impA),
        escapeCsvCell(p.tempCoeffVocPct),
        escapeCsvCell(p.tempCoeffVmpPct),
        escapeCsvCell(p.tempCoeffPmaxPct),
        escapeCsvCell(p.cellType || 'Mono-Si'),
      ].join(',')
    );
  }
  return lines.join('\n');
}

export function serializeInvertersCsv(inverters: Inverter[]): string {
  const lines = [INVERTER_CSV_HEADERS.join(',')];
  for (const inv of inverters) {
    lines.push(
      [
        escapeCsvCell(inv.manufacturer),
        escapeCsvCell(inv.model),
        escapeCsvCell(inv.acPowerKw),
        escapeCsvCell(inv.maxDcPowerW),
        escapeCsvCell(inv.maxDcVoltageV),
        escapeCsvCell(inv.startVoltageV),
        escapeCsvCell(inv.mpptMinV),
        escapeCsvCell(inv.mpptMaxV),
        escapeCsvCell(inv.nominalDcVoltageV),
        escapeCsvCell(inv.mpptCount),
        escapeCsvCell(formatMpptSpecList(inv.stringsPerMpptList, inv.stringsPerMppt, inv.mpptCount)),
        escapeCsvCell(formatMpptSpecList(inv.maxImpPerMpptList, inv.maxImpPerMpptA, inv.mpptCount)),
        escapeCsvCell(formatMpptSpecList(inv.maxIscPerMpptList, inv.maxIscPerMpptA, inv.mpptCount)),
        escapeCsvCell(inv.phase),
      ].join(',')
    );
  }
  return lines.join('\n');
}

export function serializeSizingReportCsv(
  panel: SolarPanel,
  inverter: Inverter,
  climate: SiteClimate,
  summary: StringSizingSummary
): string {
  const rows: (string | number)[][] = [
    ['Unique Solar Design — String Sizing Report'],
    ['Generated At', new Date().toISOString()],
    [],
    ['Equipment & Site Parameters'],
    ['Solar Panel', `${panel.manufacturer} ${panel.model}`, 'Pmax (W)', panel.pmaxW, 'Voc STC (V)', panel.vocV, 'Vmp STC (V)', panel.vmpV],
    ['Inverter', `${inverter.manufacturer} ${inverter.model}`, 'AC Rating (kW)', inverter.acPowerKw, 'Max DC Voltage (V)', inverter.maxDcVoltageV, 'MPPT Range (V)', `${inverter.mpptMinV}-${inverter.mpptMaxV}`],
    ['Site Min Ambient (°C)', climate.minAmbientTempC, 'Site Max Ambient (°C)', climate.maxAmbientTempC, 'Cell Temp Rise (°C)', climate.cellTempRiseC, 'Voc Safety Margin (%)', climate.vocSafetyMarginPct],
    ['Panel Voc @ Cold Min (V)', summary.panelVocColdV.toFixed(2), 'Panel Vmp @ Hot Max (V)', summary.panelVmpHotV.toFixed(2), 'Safe String Range (Panels)', `${summary.recommendedMinPanels}-${summary.recommendedMaxPanels}`, 'Absolute Max Voc Panels', summary.maxPanelsByVoc],
    [],
    ['MPPT Allocation Summary'],
    ['Total Panels on Inverter', summary.totalPanels, 'Total PV DC Power (kWp)', (summary.totalDcPowerW / 1000).toFixed(2), 'DC/AC Ratio', summary.dcAcRatio.toFixed(2), 'Overall Status', summary.overallSeverity.toUpperCase()],
    [],
    [
      'MPPT Channel',
      'Parallel Strings',
      'Panels / String',
      'Total Panels',
      'Total Power (W)',
      'Cold Voc (V)',
      'STC Vmp (V)',
      'Hot Vmp (V)',
      'Total Imp (A)',
      'Total Isc (A)',
      'Status',
    ],
  ];

  for (const ev of summary.mpptEvaluations) {
    const activeList = ev.stringPanels.filter((n) => n > 0);
    const seriesCell =
      activeList.length > 1 && new Set(activeList).size > 1
        ? activeList.join('+')
        : ev.panelsPerString;
    rows.push([
      `MPPT ${ev.mpptIndex}`,
      ev.stringsCount,
      seriesCell,
      ev.totalPanels,
      ev.totalPowerW,
      ev.vocColdV.toFixed(1),
      ev.vmpStcV.toFixed(1),
      ev.vmpHotV.toFixed(1),
      ev.totalImpA.toFixed(1),
      ev.totalIscA.toFixed(1),
      ev.severity.toUpperCase(),
    ]);
  }

  return rows.map((r) => r.map((c) => escapeCsvCell(c)).join(',')).join('\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
