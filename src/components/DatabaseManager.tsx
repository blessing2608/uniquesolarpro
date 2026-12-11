import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Lock,
  MessageSquarePlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations';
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
  onAdminSignIn: () => Promise<void>;
  onExportSampleCsv: () => void;
  onExportCurrentCsv: () => void;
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
    onAdminSignIn,
    onExportSampleCsv,
    onExportCurrentCsv,
    onResetDefaults,
    onOpenRequestModal,
  } = props;
  const labels = t(lang);

  const [query, setQuery] = useState('');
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

  const filteredPanels = useMemo(() => {
    if (props.mode !== 'panels') return [];
    const q = query.trim().toLowerCase();
    if (!q) return props.items;
    return props.items.filter(
      (p) =>
        p.manufacturer.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q) ||
        (p.cellType || '').toLowerCase().includes(q)
    );
  }, [props.mode, props.items, query]);

  const filteredInverters = useMemo(() => {
    if (props.mode !== 'inverters') return [];
    const q = query.trim().toLowerCase();
    if (!q) return props.items;
    return props.items.filter(
      (inv) =>
        inv.manufacturer.toLowerCase().includes(q) ||
        inv.model.toLowerCase().includes(q)
    );
  }, [props.mode, props.items, query]);

  const handleProcessCsvText = async (rawText: string) => {
    setImportErrors([]);
    setImportSuccess(null);

    if (!rawText.trim()) {
      setImportErrors([
        lang === 'my'
          ? 'CSV စာသား သို့မဟုတ် ဖိုင် မရှိသေးပါ။'
          : 'Please upload a CSV file or paste CSV contents.',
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
          lang === 'my'
            ? `Solar ချပ် ${result.panels.length} မျိုး Cloud Database သို့ တင်ပြီးပါပြီ (User အားလုံးထံ Sync ဖြစ်ပါပြီ)။`
            : `Published ${result.panels.length} solar panel specs to Cloud Firestore (live for all users).`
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
          lang === 'my'
            ? `Inverter ${result.inverters.length} မျိုး Cloud Database သို့ တင်ပြီးပါပြီ (User အားလုံးထံ Sync ဖြစ်ပါပြီ)။`
            : `Published ${result.inverters.length} inverter specs to Cloud Firestore (live for all users).`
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
      ? lang === 'my'
        ? 'Solar ချပ် Cloud Specification Database (CSV)'
        : 'Cloud Solar Panel Specification Database'
      : lang === 'my'
        ? 'Inverter Cloud Specification Database (CSV)'
        : 'Cloud Inverter Specification Database';

  const subtitle =
    mode === 'panels'
      ? lang === 'my'
        ? 'Admin မှ CSV တင်လိုက်သည်နှင့် User များအားလုံးထံ Real-time ချက်ချင်း Update ဖြစ်ပါသည်။'
        : 'Admin CSV uploads publish immediately to Cloud Firestore and sync live to every user.'
      : lang === 'my'
        ? 'Admin မှ Inverter MPPT/Voc စာရင်းတင်လိုက်သည်နှင့် User အားလုံးထံ ချက်ချင်းရောက်ရှိပါသည်။'
        : 'Manage shared inverter MPPT voltage windows and current limits synced live to all users.';

  return (
    <div className="space-y-6">
      {/* Header & CSV Action Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">{title}</h1>
            <p className="text-sm text-slate-600 mt-1">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onExportSampleCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {mode === 'panels' ? labels.exportPanelSample : labels.exportInverterSample}
            </button>
            <button
              type="button"
              onClick={onExportCurrentCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              {labels.exportDbCsv}
            </button>

            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowImport((v) => !v);
                    setImportErrors([]);
                    setImportSuccess(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  {labels.importCsv}
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  {labels.addEntry}
                </button>
              </>
            ) : (
              <>
                {onOpenRequestModal && (
                  <button
                    type="button"
                    onClick={onOpenRequestModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5 text-amber-400" />
                    {lang === 'my'
                      ? 'လိုချင်သော Brand / PDF ပို့ရန်'
                      : 'Request Missing Brand'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAdminSignIn}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-900 rounded-md hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {lang === 'my' ? 'Admin Login ဝင်ပြီး CSV တင်ရန်' : 'Admin Sign-In to Edit Cloud'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* CSV Import Drawer (Admin only) */}
        {showImport && isAdmin && (
          <div className="mt-5 pt-5 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {lang === 'my'
                    ? 'Cloud Database သို့ CSV ဖိုင်တင်သွင်းရန်'
                    : 'Publish CSV to Cloud Firestore'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  {lang === 'my' ? 'လိုအပ်သော Columns' : 'Columns'}:{' '}
                  {(mode === 'panels' ? SOLAR_CSV_HEADERS : INVERTER_CSV_HEADERS).join(', ')}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={!replaceExisting}
                    onChange={() => setReplaceExisting(false)}
                  />
                  {lang === 'my' ? 'လက်ရှိစာရင်းထဲ ထပ်ပေါင်းမည်' : 'Append to cloud'}
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={replaceExisting}
                    onChange={() => setReplaceExisting(true)}
                  />
                  {lang === 'my' ? 'စာရင်းအသစ်ဖြင့် အစားထိုးမည်' : 'Replace cloud catalog'}
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="border border-dashed border-slate-300 rounded-lg p-5 bg-slate-50/70 flex flex-col items-center justify-center text-center">
                <Upload className="w-6 h-6 text-slate-500 mb-2" />
                <p className="text-sm font-medium text-slate-800">
                  {lang === 'my'
                    ? 'CSV ဖိုင်ကို ဤနေရာတွင် ရွေးချယ်တင်ပါ'
                    : 'Choose a .csv file from your computer'}
                </p>
                <p className="text-xs text-slate-500 mt-1 mb-3">
                  {lang === 'my'
                    ? 'တင်ပြီးသည်နှင့် User အားလုံးထံ Auto Update ဖြစ်ပါမည်'
                    : 'Synced immediately to all active users'}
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
                  className="px-4 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  {busy
                    ? 'Uploading...'
                    : lang === 'my'
                      ? 'CSV ဖိုင်ရွေးရန်'
                      : 'Select CSV File'}
                </button>
              </div>

              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={csvPaste}
                  onChange={(e) => setCsvPaste(e.target.value)}
                  placeholder={
                    lang === 'my'
                      ? 'သို့မဟုတ် CSV စာသားကို ဤနေရာတွင် Copy/Paste လုပ်ပြီး Import နှိပ်ပါ...'
                      : 'Or paste raw CSV rows here (including header row)...'
                  }
                  className="w-full p-3 text-xs font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:border-amber-600"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImport(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    {lang === 'my' ? 'ပိတ်မည်' : 'Close'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleProcessCsvText(csvPaste)}
                    className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
                  >
                    {lang === 'my' ? 'Cloud သို့ တင်မည်' : 'Publish Pasted CSV'}
                  </button>
                </div>
              </div>
            </div>

            {importSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{importSuccess}</span>
              </div>
            )}

            {importErrors.length > 0 && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 space-y-1">
                {importErrors.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Search + Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                lang === 'my'
                  ? 'Brand သို့မဟုတ် Model အမည်ဖြင့် ရှာဖွေရန်...'
                  : 'Search by manufacturer or model...'
              }
              className="w-full h-9 pl-9 pr-3 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
            />
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="tabular-nums">
              {props.items.length}{' '}
              {mode === 'panels'
                ? lang === 'my'
                  ? 'ချပ် အမျိုးအစား'
                  : 'modules'
                : lang === 'my'
                  ? 'Inverter အမျိုးအစား'
                  : 'inverters'}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={onResetDefaults}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {labels.resetDefaults}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Card View (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {props.mode === 'panels' ? (
            filteredPanels.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {lang === 'my'
                  ? 'ကိုက်ညီသော Solar ချပ် မတွေ့ပါ။'
                  : 'No matching solar panels found.'}
              </div>
            ) : (
              filteredPanels.map((p) => {
                const isSelected = p.id === props.selectedId;
                return (
                  <div key={`m-panel-${p.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900">
                          {p.manufacturer} {p.model}
                        </div>
                        <div className="text-xs text-slate-500">
                          {p.cellType || 'Mono-Si'}
                          {isSelected ? (
                            <>
                              {' '}
                              ·{' '}
                              <span className="text-amber-700 font-medium">
                                {lang === 'my' ? 'လက်ရှိအသုံးပြုနေသည်' : 'Active'}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => props.onSelectForSizing(p.id)}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded shrink-0"
                      >
                        {lang === 'my' ? 'ရွေးမည်' : 'Use'}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-1">
                      <div>
                        <span className="text-slate-500 font-sans">Pmax: </span>
                        <span className="font-semibold">{p.pmaxW}W</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans">Voc: </span>
                        <span>{p.vocV}V</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans">Vmp: </span>
                        <span>{p.vmpV}V</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans">Isc: </span>
                        <span>{p.iscA}A</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans">Imp: </span>
                        <span>{p.impA}A</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-sans">TC: </span>
                        <span>{p.tempCoeffVocPct}%</span>
                      </div>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingPanel(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded text-slate-700"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onDeleteItem(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-red-200 rounded text-red-700"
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
            <div className="p-8 text-center text-sm text-slate-500">
              {lang === 'my'
                ? 'ကိုက်ညီသော Inverter မတွေ့ပါ။'
                : 'No matching inverters found.'}
            </div>
          ) : (
            filteredInverters.map((inv) => {
              const isSelected = inv.id === props.selectedId;
              return (
                <div key={`m-inv-${inv.id}`} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900">
                        {inv.manufacturer} {inv.model}
                      </div>
                      <div className="text-xs text-slate-500">
                        {inv.phase} · Start {inv.startVoltageV}V
                        {isSelected ? (
                          <>
                            {' '}
                            ·{' '}
                            <span className="text-amber-700 font-medium">
                              {lang === 'my' ? 'လက်ရှိအသုံးပြုနေသည်' : 'Active'}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => props.onSelectForSizing(inv.id)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded shrink-0"
                    >
                      {lang === 'my' ? 'ရွေးမည်' : 'Use'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums pt-1">
                    <div>
                      <span className="text-slate-500 font-sans">AC / DC: </span>
                      <span className="font-semibold">
                        {inv.acPowerKw}kW / {(inv.maxDcPowerW / 1000).toFixed(1)}kW
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-sans">Max Voc: </span>
                      <span className="text-red-700 font-semibold">{inv.maxDcVoltageV}V</span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-sans">MPPT: </span>
                      <span>
                        {inv.mpptMinV}–{inv.mpptMaxV}V
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 font-sans">Str: </span>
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
                      <span className="text-slate-500 font-sans">Imp / Isc: </span>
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded text-slate-700"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onDeleteItem(inv.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-red-200 rounded text-red-700"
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
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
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
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredPanels.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                      {lang === 'my'
                        ? 'ကိုက်ညီသော Solar ချပ် မတွေ့ပါ။'
                        : 'No matching solar panels found.'}
                    </td>
                  </tr>
                ) : (
                  filteredPanels.map((p) => {
                    const isSelected = p.id === props.selectedId;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {p.manufacturer} {p.model}
                          </div>
                          <div className="text-xs text-slate-500">
                            {p.cellType || 'Mono-Si'}
                            {isSelected ? (
                              <>
                                {' '}
                                ·{' '}
                                <span className="text-amber-700 font-medium">
                                  {lang === 'my' ? 'လက်ရှိအသုံးပြုနေသည်' : 'Active in Sizing'}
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
                              className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded text-slate-800 hover:bg-slate-100"
                            >
                              {lang === 'my' ? 'ရွေးမည်' : 'Use'}
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Edit panel"
                                  onClick={() => setEditingPanel(p)}
                                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Delete panel"
                                  onClick={() => props.onDeleteItem(p.id)}
                                  className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50"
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
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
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
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredInverters.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                      {lang === 'my'
                        ? 'ကိုက်ညီသော Inverter မတွေ့ပါ။'
                        : 'No matching inverters found.'}
                    </td>
                  </tr>
                ) : (
                  filteredInverters.map((inv) => {
                    const isSelected = inv.id === props.selectedId;
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {inv.manufacturer} {inv.model}
                          </div>
                          <div className="text-xs text-slate-500">
                            {inv.phase} · Start {inv.startVoltageV}V
                            {isSelected ? (
                              <>
                                {' '}
                                ·{' '}
                                <span className="text-amber-700 font-medium">
                                  {lang === 'my' ? 'လက်ရှိအသုံးပြုနေသည်' : 'Active in Sizing'}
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
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700 font-medium">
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
                              <span className="text-slate-400">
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
                              className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded text-slate-800 hover:bg-slate-100"
                            >
                              {lang === 'my' ? 'ရွေးမည်' : 'Use'}
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  aria-label="Edit inverter"
                                  onClick={() => openEditInverter(inv)}
                                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Delete inverter"
                                  onClick={() => props.onDeleteItem(inv.id)}
                                  className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50"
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePanelForm}
            className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {lang === 'my' ? 'Solar ချပ် Specification ထည့်/ပြင်ရန်' : 'Solar Panel Specification'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPanel(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Manufacturer</span>
                <input
                  required
                  value={editingPanel.manufacturer}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, manufacturer: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Model</span>
                <input
                  required
                  value={editingPanel.model}
                  onChange={(e) => setEditingPanel({ ...editingPanel, model: e.target.value })}
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Pmax (W)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.pmaxW}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, pmaxW: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Cell Type</span>
                <input
                  value={editingPanel.cellType || ''}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, cellType: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Voc STC (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.vocV}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, vocV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Vmp STC (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.vmpV}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, vmpV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Isc STC (A)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.iscA}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, iscA: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Imp STC (A)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.impA}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, impA: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Temp Coeff Voc (%/°C)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.tempCoeffVocPct}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, tempCoeffVocPct: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Temp Coeff Vmp (%/°C)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingPanel.tempCoeffVmpPct}
                  onChange={(e) =>
                    setEditingPanel({ ...editingPanel, tempCoeffVmpPct: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingPanel(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Save to Cloud'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Add Inverter Modal */}
      {editingInverter && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveInverterForm}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {lang === 'my' ? 'Inverter Specification ထည့်/ပြင်ရန်' : 'Inverter Specification'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingInverter(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Manufacturer</span>
                <input
                  required
                  value={editingInverter.manufacturer}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, manufacturer: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md text-sm"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium text-slate-700">Model</span>
                <input
                  required
                  value={editingInverter.model}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, model: e.target.value })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">AC Power (kW)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.acPowerKw}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, acPowerKw: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Max DC Power (W)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.maxDcPowerW}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, maxDcPowerW: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Phase</span>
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
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md bg-white text-sm"
                >
                  <option value="1-Phase">1-Phase</option>
                  <option value="3-Phase">3-Phase</option>
                  <option value="On Grid">On Grid</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Max DC Voltage (V)</span>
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
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Start Voltage (V)</span>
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
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Nominal DC (V)</span>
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
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">MPPT Min (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.mpptMinV}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, mpptMinV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">MPPT Max (V)</span>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingInverter.mpptMaxV}
                  onChange={(e) =>
                    setEditingInverter({ ...editingInverter, mpptMaxV: Number(e.target.value) })
                  }
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">MPPT Count</span>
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
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Strings / MPPT (e.g. 2 or 2,1)</span>
                <input
                  type="text"
                  required
                  placeholder="2 or 2,1 or 2+1"
                  value={invStringsInput}
                  onChange={(e) => setInvStringsInput(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Max Imp / MPPT (A)</span>
                <input
                  type="text"
                  required
                  placeholder="26 or 26,13"
                  value={invImpInput}
                  onChange={(e) => setInvImpInput(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Max Isc / MPPT (A)</span>
                <input
                  type="text"
                  required
                  placeholder="34 or 34,17"
                  value={invIscInput}
                  onChange={(e) => setInvIscInput(e.target.value)}
                  className="w-full h-9 px-2.5 border border-slate-300 rounded-md font-mono text-sm"
                />
              </label>
            </div>

            {invModalError && (
              <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-700">
                {invModalError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingInverter(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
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
