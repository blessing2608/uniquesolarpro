import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  MessageSquarePlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { pickLang, t } from '../i18n/translations';
import { Inverter, Language, SolarPanel } from '../types/solar';
import {
  INVERTER_CSV_HEADERS,
  SOLAR_CSV_HEADERS,
  parseInvertersCsv,
  parsePerMpptSpec,
  parseSolarPanelsCsv,
} from '../utils/csv';
import { formatMpptSpecList, getTotalInverterStrings } from '../utils/solarMath';

type BaseProps = {
  lang: Language;
  isAdmin: boolean;
  onResetDefaults: () => Promise<void> | void;
  onOpenRequestModal?: () => void;
};

type PanelModeProps = BaseProps & {
  mode: 'panels';
  items: SolarPanel[];
  selectedId: string;
  onSelectForSizing: (id: string) => void;
  onSaveItem: (item: SolarPanel) => Promise<void> | void;
  onDeleteItem: (id: string) => Promise<void> | void;
  onImportItems: (items: SolarPanel[], replace: boolean) => Promise<void> | void;
};

type InverterModeProps = BaseProps & {
  mode: 'inverters';
  items: Inverter[];
  selectedId: string;
  onSelectForSizing: (id: string) => void;
  onSaveItem: (item: Inverter) => Promise<void> | void;
  onDeleteItem: (id: string) => Promise<void> | void;
  onImportItems: (items: Inverter[], replace: boolean) => Promise<void> | void;
};

type DatabaseManagerProps = PanelModeProps | InverterModeProps;

const EMPTY_PANEL: Omit<SolarPanel, 'id'> = {
  manufacturer: '',
  model: '',
  pmaxW: 550,
  vocV: 49.9,
  vmpV: 41.9,
  iscA: 14.0,
  impA: 13.1,
  tempCoeffVocPct: -0.26,
  tempCoeffVmpPct: -0.34,
  tempCoeffPmaxPct: -0.32,
  cellType: 'N-Type Mono',
};

const EMPTY_INVERTER: Omit<Inverter, 'id'> = {
  manufacturer: '',
  model: '',
  acPowerKw: 10,
  maxDcPowerW: 15000,
  maxDcVoltageV: 1000,
  startVoltageV: 180,
  mpptMinV: 200,
  mpptMaxV: 850,
  nominalDcVoltageV: 600,
  mpptCount: 2,
  stringsPerMppt: 1,
  maxImpPerMpptA: 15,
  maxIscPerMpptA: 20,
  phase: '3-Phase',
};

export const DatabaseManager: React.FC<DatabaseManagerProps> = (props) => {
  const {
    lang,
    mode,
    isAdmin,
    onResetDefaults,
    onOpenRequestModal,
  } = props;
  const labels = t(lang);

  const [query, setQuery] = useState('');
  const [selectedBrand, setSelectedBrand] = useState<string>('__ALL__');
  const [showImport, setShowImport] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [csvPaste, setCsvPaste] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editingPanel, setEditingPanel] = useState<SolarPanel | null>(null);
  const [editingInverter, setEditingInverter] = useState<Inverter | null>(null);
  const [invStringsInput, setInvStringsInput] = useState('1');
  const [invImpInput, setInvImpInput] = useState('15');
  const [invIscInput, setInvIscInput] = useState('20');
  const [invModalError, setInvModalError] = useState<string | null>(null);

  const openEditInverter = (inv: Inverter) => {
    setInvModalError(null);
    setInvStringsInput(
      formatMpptSpecList(inv.stringsPerMpptList, inv.stringsPerMppt, inv.mpptCount)
    );
    setInvImpInput(
      formatMpptSpecList(inv.maxImpPerMpptList, inv.maxImpPerMpptA, inv.mpptCount)
    );
    setInvIscInput(
      formatMpptSpecList(inv.maxIscPerMpptList, inv.maxIscPerMpptA, inv.mpptCount)
    );
    setEditingInverter(inv);
  };

  const normalizeBrandKey = (raw?: string) => (raw || '').trim().toLowerCase() || '__other__';
  const displayBrandLabel = (raw?: string) => (raw || '').trim() || 'Other';

  const brandOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const item of props.items) {
      const key = normalizeBrandKey(item.manufacturer);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label: displayBrandLabel(item.manufacturer), count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [props.items]);

  const effectiveBrand =
    selectedBrand === '__ALL__' || brandOptions.some((b) => b.key === selectedBrand)
      ? selectedBrand
      : '__ALL__';

  const filteredPanels = useMemo(() => {
    if (props.mode !== 'panels') return [];
    const q = query.trim().toLowerCase();
    return props.items.filter((p) => {
      if (effectiveBrand !== '__ALL__' && normalizeBrandKey(p.manufacturer) !== effectiveBrand) {
        return false;
      }
      if (!q) return true;
      return (
        p.manufacturer.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q) ||
        (p.cellType || '').toLowerCase().includes(q)
      );
    });
  }, [props.mode, props.items, effectiveBrand, query]);

  const filteredInverters = useMemo(() => {
    if (props.mode !== 'inverters') return [];
    const q = query.trim().toLowerCase();
    return props.items.filter((inv) => {
      if (effectiveBrand !== '__ALL__' && normalizeBrandKey(inv.manufacturer) !== effectiveBrand) {
        return false;
      }
      if (!q) return true;
      return (
        inv.manufacturer.toLowerCase().includes(q) ||
        inv.model.toLowerCase().includes(q)
      );
    });
  }, [props.mode, props.items, effectiveBrand, query]);

  const handleProcessCsvText = async (rawText: string) => {
    setImportErrors([]);
    setImportSuccess(null);

    if (!rawText.trim()) {
      setImportErrors([
        pickLang(
          lang,
          'Please upload a CSV file or paste CSV contents.',
          'CSV စာသား သို့မဟုတ် ဖိုင် မရှိသေးပါ။',
          '请先上传 CSV 文件或粘贴 CSV 内容。'
        ),
      ]);
      return;
    }

    setBusy(true);
    try {
      if (props.mode === 'panels') {
        const result = parseSolarPanelsCsv(rawText);
        if (result.errors.length > 0 && result.panels.length === 0) {
          setImportErrors(result.errors);
          return;
        }
        await props.onImportItems(result.panels, replaceExisting);
        setImportErrors(result.errors);
        setImportSuccess(
          pickLang(
            lang,
            `Published ${result.panels.length} solar panel specs to Cloud Firestore (live for all users).`,
            `Solar ချပ် ${result.panels.length} မျိုး Cloud Database သို့ တင်ပြီးပါပြီ (User အားလုံးထံ Sync ဖြစ်ပါပြီ)။`,
            `已将 ${result.panels.length} 条光伏组件规格发布到云端数据库（所有用户实时同步）。`
          )
        );
        setCsvPaste('');
      } else {
        const result = parseInvertersCsv(rawText);
        if (result.errors.length > 0 && result.inverters.length === 0) {
          setImportErrors(result.errors);
          return;
        }
        await props.onImportItems(result.inverters, replaceExisting);
        setImportErrors(result.errors);
        setImportSuccess(
          pickLang(
            lang,
            `Published ${result.inverters.length} inverter specs to Cloud Firestore (live for all users).`,
            `Inverter ${result.inverters.length} မျိုး Cloud Database သို့ တင်ပြီးပါပြီ (User အားလုံးထံ Sync ဖြစ်ပါပြီ)။`,
            `已将 ${result.inverters.length} 条逆变器规格发布到云端数据库（所有用户实时同步）。`
          )
        );
        setCsvPaste('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      void handleProcessCsvText(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const openAddModal = () => {
    if (mode === 'panels') {
      setEditingPanel({
        id: `panel-${Date.now()}`,
        ...EMPTY_PANEL,
      });
    } else {
      openEditInverter({
        id: `inv-${Date.now()}`,
        ...EMPTY_INVERTER,
      });
    }
  };

  const handleSavePanelForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (props.mode !== 'panels' || !editingPanel) return;
    setBusy(true);
    try {
      await props.onSaveItem({
        ...editingPanel,
        manufacturer: editingPanel.manufacturer.trim() || 'Custom',
        model: editingPanel.model.trim() || 'Solar Panel',
        tempCoeffVocPct:
          editingPanel.tempCoeffVocPct > 0
            ? -editingPanel.tempCoeffVocPct
            : editingPanel.tempCoeffVocPct,
        tempCoeffVmpPct:
          editingPanel.tempCoeffVmpPct > 0
            ? -editingPanel.tempCoeffVmpPct
            : editingPanel.tempCoeffVmpPct,
        tempCoeffPmaxPct:
          editingPanel.tempCoeffPmaxPct > 0
            ? -editingPanel.tempCoeffPmaxPct
            : editingPanel.tempCoeffPmaxPct,
      });
      setEditingPanel(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInverterForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (props.mode !== 'inverters' || !editingInverter) return;
    setInvModalError(null);
    setBusy(true);
    try {
      const mpptCount = Math.max(1, Math.min(64, Math.round(editingInverter.mpptCount || 1)));
      const stringsSpec = parsePerMpptSpec(invStringsInput, mpptCount, {
        integer: true,
        min: 1,
        max: 32,
        fieldName: 'Strings / MPPT',
      });
      const impSpec = parsePerMpptSpec(invImpInput, mpptCount, {
        integer: false,
        min: 0.1,
        max: 500,
        fieldName: 'Max Imp / MPPT (A)',
      });
      const iscSpec = parsePerMpptSpec(invIscInput, mpptCount, {
        integer: false,
        min: 0.1,
        max: 600,
        fieldName: 'Max Isc / MPPT (A)',
      });

      await props.onSaveItem({
        ...editingInverter,
        mpptCount,
        stringsPerMppt: stringsSpec.scalar,
        stringsPerMpptList: stringsSpec.list,
        maxImpPerMpptA: impSpec.scalar,
        maxImpPerMpptList: impSpec.list,
        maxIscPerMpptA: iscSpec.scalar,
        maxIscPerMpptList: iscSpec.list,
        manufacturer: editingInverter.manufacturer.trim() || 'Custom',
        model: editingInverter.model.trim() || 'Inverter',
      });
      setEditingInverter(null);
    } catch (err) {
      setInvModalError(err instanceof Error ? err.message : 'Invalid inverter fields.');
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === 'panels'
      ? pickLang(
          lang,
          'Solar Panel Specification Database',
          'Solar ချပ် Specification Database',
          '光伏组件规格数据库'
        )
      : pickLang(lang, 'Inverter Specification Database', 'Inverter Specification Database', '逆变器规格数据库');

  return (
    <div className="space-y-6">
      {/* Header & CSV Action Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{title}</h1>
          <div className="flex flex-wrap items-center gap-2 shrink-0">

            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowImport((v) => !v);
                    setImportErrors([]);
                    setImportSuccess(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-md hover:bg-slate-800 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  {labels.importCsv}
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  {labels.addEntry}
                </button>
              </>
            ) : onOpenRequestModal ? (
              <button
                type="button"
                onClick={onOpenRequestModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-md hover:bg-slate-800 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-amber-400 dark:text-slate-950" />
                {pickLang(
                  lang,
                  'Request Missing Brand',
                  'လိုချင်သော Brand / PDF ပို့ရန်',
                  '申请添加缺失品牌 / PDF'
                )}
              </button>
            ) : null}
          </div>
        </div>

        {/* CSV Import Drawer (Admin only) */}
        {showImport && isAdmin && (
          <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {pickLang(
                    lang,
                    'Publish CSV to Cloud Firestore',
                    'Cloud Database သို့ CSV ဖိုင်တင်သွင်းရန်',
                    '上传 CSV 数据至云端数据库'
                  )}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  {pickLang(lang, 'Columns', 'လိုအပ်သော Columns', '字段列')}:{' '}
                  {(mode === 'panels' ? SOLAR_CSV_HEADERS : INVERTER_CSV_HEADERS).join(', ')}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={!replaceExisting}
                    onChange={() => setReplaceExisting(false)}
                  />
                  {pickLang(lang, 'Append to cloud', 'လက်ရှိစာရင်းထဲ ထပ်ပေါင်းမည်', '追加到云端目录')}
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={replaceExisting}
                    onChange={() => setReplaceExisting(true)}
                  />
                  {pickLang(lang, 'Replace cloud catalog', 'စာရင်းအသစ်ဖြင့် အစားထိုးမည်', '替换现有目录')}
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-5 bg-slate-50/70 dark:bg-slate-800/50 flex flex-col items-center justify-center text-center">
                <Upload className="w-6 h-6 text-slate-500 dark:text-slate-400 mb-2" />
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {pickLang(
                    lang,
                    'Choose a .csv file from your computer',
                    'CSV ဖိုင်ကို ဤနေရာတွင် ရွေးချယ်တင်ပါ',
                    '从本地选择 .csv 文件上传'
                  )}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-3">
                  {pickLang(
                    lang,
                    'Synced immediately to all active users',
                    'တင်ပြီးသည်နှင့် User အားလုံးထံ Auto Update ဖြစ်ပါမည်',
                    '上传后立即实时同步给所有用户'
                  )}
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
                >
                  {busy
                    ? pickLang(lang, 'Uploading...', 'တင်နေသည်...', '上传中...')
                    : pickLang(lang, 'Select CSV File', 'CSV ဖိုင်ရွေးရန်', '选择 CSV 文件')}
                </button>
              </div>

              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={csvPaste}
                  onChange={(e) => setCsvPaste(e.target.value)}
                  placeholder={pickLang(
                    lang,
                    'Or paste raw CSV rows here (including header row)...',
                    'သို့မဟုတ် CSV စာသားကို ဤနေရာတွင် Copy/Paste လုပ်ပြီး Import နှိပ်ပါ...',
                    '或在此处粘贴原始 CSV 内容（含表头行）...'
                  )}
                  className="w-full p-3 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImport(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    {pickLang(lang, 'Close', 'ပိတ်မည်', '关闭')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleProcessCsvText(csvPaste)}
                    className="px-4 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-md hover:bg-slate-800 dark:hover:bg-amber-400 disabled:opacity-50"
                  >
                    {pickLang(lang, 'Publish Pasted CSV', 'Cloud သို့ တင်မည်', '发布粘贴的 CSV')}
                  </button>
                </div>
              </div>
            </div>

            {importSuccess && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-md text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>{importSuccess}</span>
              </div>
            )}

            {importErrors.length > 0 && (
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-md text-xs text-red-800 dark:text-red-200 space-y-1">
                {importErrors.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Search + Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[240px]">
            <select
              aria-label={pickLang(lang, 'Filter by Brand', 'Brand ရွေးရန်', '按品牌筛选')}
              value={effectiveBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="h-9 px-3 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-600 dark:focus:border-amber-500 shrink-0"
            >
              <option value="__ALL__">
                {labels.allBrands} ({props.items.length})
              </option>
              {brandOptions.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label} ({b.count})
                </option>
              ))}
            </select>
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={pickLang(
                  lang,
                  'Search by model name...',
                  'Model အမည်ဖြင့် ရှာဖွေရန်...',
                  '按型号名称搜索...'
                )}
                className="w-full h-9 pl-9 pr-3 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {effectiveBrand !== '__ALL__' || query.trim()
                ? `${mode === 'panels' ? filteredPanels.length : filteredInverters.length} / `
                : ''}
              {props.items.length}{' '}
              {mode === 'panels'
                ? pickLang(lang, 'modules', 'ချပ် အမျိုးအစား', '款组件')
                : pickLang(lang, 'inverters', 'Inverter အမျိုးအစား', '款逆变器')}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={onResetDefaults}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {labels.resetDefaults}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Card View (< md) */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {props.mode === 'panels' ? (
            filteredPanels.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'No matching solar panels found.',
                  'ကိုက်ညီသော Solar ချပ် မတွေ့ပါ။',
                  '未找到匹配的光伏组件。'
                )}
              </div>
            ) : (
              filteredPanels.map((p) => {
                const isSelected = p.id === props.selectedId;
                return (
                  <div key={`m-panel-${p.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                          {p.manufacturer} {p.model}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {p.cellType || 'Mono-Si'}
                          {isSelected ? (
                            <>
                              {' '}
                              ·{' '}
                              <span className="text-amber-700 dark:text-amber-400 font-medium">
                                {pickLang(lang, 'Active', 'လက်ရှိအသုံးပြုနေသည်', '当前选用')}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => props.onSelectForSizing(p.id)}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded shrink-0"
                      >
                        {pickLang(lang, 'Use', 'ရွေးမည်', '选用')}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-1 text-slate-800 dark:text-slate-200">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 font-sans">Pmax: </span>
                        <span className="font-semibold">{p.pmaxW}W</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 font-sans">Voc: </span>
                        <span>{p.vocV}V</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 font-sans">Vmp: </span>
                        <span>{p.vmpV}V</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 font-sans">Isc: </span>
                        <span>{p.iscA}A</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 font-sans">Imp: </span>
                        <span>{p.impA}A</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 font-sans">TC: </span>
                        <span>{p.tempCoeffVocPct}%</span>
                      </div>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingPanel(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onDeleteItem(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-red-200 dark:border-red-900 rounded text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                        >
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : filteredInverters.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {pickLang(
                lang,
                'No matching inverters found.',
                'ကိုက်ညီသော Inverter မတွေ့ပါ။',
                '未找到匹配的逆变器。'
              )}
            </div>
          ) : (
            filteredInverters.map((inv) => {
              const isSelected = inv.id === props.selectedId;
              return (
                <div key={`m-inv-${inv.id}`} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {inv.manufacturer} {inv.model}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {inv.phase} · Rated PV Voltage {inv.startVoltageV}V
                        {isSelected ? (
                          <>
                            {' '}
                            ·{' '}
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              {pickLang(lang, 'Active', 'လက်ရှိအသုံးပြုနေသည်', '当前选用')}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => props.onSelectForSizing(inv.id)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded shrink-0"
                    >
                      {pickLang(lang, 'Use', 'ရွေးမည်', '选用')}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums pt-1 text-slate-800 dark:text-slate-200">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 font-sans">AC / DC: </span>
                      <span className="font-semibold">
                        {inv.acPowerKw}kW / {(inv.maxDcPowerW / 1000).toFixed(1)}kW
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 font-sans">Max Voc: </span>
                      <span className="text-red-700 dark:text-red-400 font-semibold">
                        {inv.maxDcVoltageV}V
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 font-sans">MPPT: </span>
                      <span>
                        {inv.mpptMinV}–{inv.mpptMaxV}V
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 font-sans">Str: </span>
                      <span>
                        {inv.stringsPerMpptList
                          ? `${inv.mpptCount} (${formatMpptSpecList(
                              inv.stringsPerMpptList,
                              inv.stringsPerMppt,
                              inv.mpptCount,
                              '+'
                            )})`
                          : `${inv.mpptCount} × ${inv.stringsPerMppt}`}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-500 dark:text-slate-400 font-sans">Imp / Isc: </span>
                      <span>
                        {formatMpptSpecList(
                          inv.maxImpPerMpptList,
                          inv.maxImpPerMpptA,
                          inv.mpptCount
                        )}{' '}
                        /{' '}
                        {formatMpptSpecList(
                          inv.maxIscPerMpptList,
                          inv.maxIscPerMpptA,
                          inv.mpptCount
                        )}
                        A
                      </span>
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openEditInverter(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onDeleteItem(inv.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-red-200 dark:border-red-900 rounded text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Tablet & Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          {props.mode === 'panels' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4 whitespace-nowrap">Manufacturer & Model</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Pmax (W)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Voc (V)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Vmp (V)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Isc (A)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Imp (A)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">TC Voc</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">TC Vmp</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm text-slate-800 dark:text-slate-200">
                {filteredPanels.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      {pickLang(
                        lang,
                        'No matching solar panels found.',
                        'ကိုက်ညီသော Solar ချပ် မတွေ့ပါ။',
                        '未找到匹配的光伏组件。'
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredPanels.map((p) => {
                    const isSelected = p.id === props.selectedId;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.manufacturer} {p.model}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {p.cellType || 'Mono-Si'}
                            {isSelected ? (
                              <>
                                {' '}
                                ·{' '}
                                <span className="text-amber-700 dark:text-amber-400 font-medium">
                                  {pickLang(lang, 'Active in Sizing', 'လက်ရှိအသုံးပြုနေသည်', '设计中选用')}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                          {p.pmaxW}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{p.vocV}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{p.vmpV}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{p.iscA}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{p.impA}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {p.tempCoeffVocPct}%
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {p.tempCoeffVmpPct}%
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => props.onSelectForSizing(p.id)}
                              className="px-2.5 py-1 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {pickLang(lang, 'Use', 'ရွေးမည်', '选用')}
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Edit panel"
                                  onClick={() => setEditingPanel(p)}
                                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Delete panel"
                                  onClick={() => props.onDeleteItem(p.id)}
                                  className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-red-700 dark:hover:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4 whitespace-nowrap">Manufacturer & Model</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">AC (kW)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Max DC (kW)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Max Voc (V)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">MPPT (V)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">MPPT × Str</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Imp / Isc (A)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm text-slate-800 dark:text-slate-200">
                {filteredInverters.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      {pickLang(
                        lang,
                        'No matching inverters found.',
                        'ကိုက်ညီသော Inverter မတွေ့ပါ။',
                        '未找到匹配的逆变器。'
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredInverters.map((inv) => {
                    const isSelected = inv.id === props.selectedId;
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {inv.manufacturer} {inv.model}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {inv.phase} · Rated PV Voltage {inv.startVoltageV}V
                            {isSelected ? (
                              <>
                                {' '}
                                ·{' '}
                                <span className="text-amber-700 dark:text-amber-400 font-medium">
                                  {pickLang(lang, 'Active in Sizing', 'လက်ရှိအသုံးပြုနေသည်', '设计中选用')}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                          {inv.acPowerKw}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {(inv.maxDcPowerW / 1000).toFixed(1)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700 dark:text-red-400 font-medium">
                          {inv.maxDcVoltageV}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {inv.mpptMinV}–{inv.mpptMaxV}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {inv.stringsPerMpptList ? (
                            <span>
                              {inv.mpptCount} ·{' '}
                              {formatMpptSpecList(
                                inv.stringsPerMpptList,
                                inv.stringsPerMppt,
                                inv.mpptCount,
                                '+'
                              )}{' '}
                              <span className="text-slate-400 dark:text-slate-500">
                                ({getTotalInverterStrings(inv)}S)
                              </span>
                            </span>
                          ) : (
                            <span>
                              {inv.mpptCount} × {inv.stringsPerMppt}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatMpptSpecList(
                            inv.maxImpPerMpptList,
                            inv.maxImpPerMpptA,
                            inv.mpptCount
                          )}{' '}
                          /{' '}
                          {formatMpptSpecList(
                            inv.maxIscPerMpptList,
                            inv.maxIscPerMpptA,
                            inv.mpptCount
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => props.onSelectForSizing(inv.id)}
                              className="px-2.5 py-1 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {pickLang(lang, 'Use', 'ရွေးမည်', '选用')}
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Edit inverter"
                                  onClick={() => openEditInverter(inv)}
                                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Delete inverter"
                                  onClick={() => props.onDeleteItem(inv.id)}
                                  className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-red-700 dark:hover:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Edit / Add Panel Modal */}
      {editingPanel && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePanelForm}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {pickLang(
                  lang,
                  'Solar Panel Specification',
                  'Solar ချပ် Specification ထည့်/ပြင်ရန်',
                  '添加 / 编辑光伏组件规格'
                )}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPanel(null)}
                className="p-1 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Manufacturer</span>
                <input
                  required
                  value={editingPanel.manufacturer}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, manufacturer: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Model</span>
                <input
                  required
                  value={editingPanel.model}
                  onChange={(e) => setEditingPanel({ ...editingPanel, model: e.target.value })}
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Pmax (W)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.pmaxW}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, pmaxW: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Cell Type</span>
                <input
                  value={editingPanel.cellType || ''}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, cellType: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Voc STC (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.vocV}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, vocV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Vmp STC (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.vmpV}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, vmpV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Isc STC (A)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.iscA}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, iscA: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Imp STC (A)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.impA}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, impA: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Temp Coeff Voc (%/°C)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.tempCoeffVocPct}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, tempCoeffVocPct: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Temp Coeff Vmp (%/°C)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.tempCoeffVmpPct}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, tempCoeffVmpPct: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingPanel(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-md hover:bg-slate-800 dark:hover:bg-amber-400 disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Save to Cloud'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Add Inverter Modal */}
      {editingInverter && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveInverterForm}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {pickLang(
                  lang,
                  'Inverter Specification',
                  'Inverter Specification ထည့်/ပြင်ရန်',
                  '添加 / 编辑逆变器规格'
                )}
              </h3>
              <button
                type="button"
                onClick={() => setEditingInverter(null)}
                className="p-1 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Manufacturer</span>
                <input
                  required
                  value={editingInverter.manufacturer}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, manufacturer: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium text-slate-700 dark:text-slate-300">Model</span>
                <input
                  required
                  value={editingInverter.model}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, model: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">AC Power (kW)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.acPowerKw}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, acPowerKw: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Max DC Power (W)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.maxDcPowerW}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, maxDcPowerW: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Phase</span>
                <select
                  value={editingInverter.phase}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditingInverter({
                      ...editingInverter,
                      phase:
                        val === '1-Phase'
                          ? '1-Phase'
                          : val === 'On Grid'
                            ? 'On Grid'
                            : '3-Phase',
                    });
                  }}
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                >
                  <option value="1-Phase">1-Phase</option>
                  <option value="3-Phase">3-Phase</option>
                  <option value="On Grid">On Grid</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Max DC Voltage (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.maxDcVoltageV}
                  onChange={(e) =>
                    setEditingInverter({
                      ...editingInverter,
                      maxDcVoltageV: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Rated PV Voltage (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.startVoltageV}
                  onChange={(e) =>
                    setEditingInverter({
                      ...editingInverter,
                      startVoltageV: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Nominal DC (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.nominalDcVoltageV}
                  onChange={(e) =>
                    setEditingInverter({
                      ...editingInverter,
                      nominalDcVoltageV: Number(e.target.value),
                    })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">MPPT Min (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.mpptMinV}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, mpptMinV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">MPPT Max (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.mpptMaxV}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, mpptMaxV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">MPPT Count</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  required
                  value={editingInverter.mpptCount}
                  onChange={(e) =>
                    setEditingInverter({
                      ...editingInverter,
                      mpptCount: Math.max(1, Number(e.target.value)),
                    })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Strings / MPPT (e.g. 2 or 2,1)</span>
                <input
                  type="text"
                  required
                  placeholder="2 or 2,1 or 2+1"
                  value={invStringsInput}
                  onChange={(e) => setInvStringsInput(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Max Imp / MPPT (A)</span>
                <input
                  type="text"
                  required
                  placeholder="26 or 26,13"
                  value={invImpInput}
                  onChange={(e) => setInvImpInput(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">Max Isc / MPPT (A)</span>
                <input
                  type="text"
                  required
                  placeholder="34 or 34,17"
                  value={invIscInput}
                  onChange={(e) => setInvIscInput(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-sm focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
                />
              </label>
            </div>

            {invModalError && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded text-xs text-red-700 dark:text-red-300">
                {invModalError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingInverter(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-md hover:bg-slate-800 dark:hover:bg-amber-400 disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Save to Cloud'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
