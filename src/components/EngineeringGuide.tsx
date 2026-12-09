import React from 'react';
import { Cloud, FileSpreadsheet, ThermometerSnowflake, ThermometerSun } from 'lucide-react';
import { Language } from '../types/solar';
import { INVERTER_CSV_HEADERS, SOLAR_CSV_HEADERS } from '../utils/csv';
import { t } from '../i18n/translations';

interface EngineeringGuideProps {
  lang: Language;
  onExportSolarSample: () => void;
  onExportInverterSample: () => void;
}

export const EngineeringGuide: React.FC<EngineeringGuideProps> = ({
  lang,
  onExportSolarSample,
  onExportInverterSample,
}) => {
  const labels = t(lang);

  return (
    <div className="space-y-6">
      {/* Firebase vs Supabase Permanent Free Cloud Comparison */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Cloud className="w-5 h-5 text-amber-600" />
          <h2 className="text-lg font-bold text-slate-900">
            {lang === 'my'
              ? 'Free Cloud Database ရွေးချယ်မှု — Firebase vs Supabase'
              : 'Free Cloud Comparison — Firebase Spark vs Supabase Free'}
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3">Feature</th>
                <th className="py-2.5 px-3">Firebase (Spark Free — Active)</th>
                <th className="py-2.5 px-3">Supabase (Free Tier)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2.5 px-3 font-medium">Inactivity Pause</td>
                <td className="py-2.5 px-3 text-emerald-800 font-medium">
                  {lang === 'my'
                    ? 'အမြဲတမ်း Active (Pause မလုပ်ပါ)'
                    : 'Never pauses — always online permanently'}
                </td>
                <td className="py-2.5 px-3 text-amber-700">
                  {lang === 'my'
                    ? '၇ ရက်အသုံးမပြုလျှင် Auto-Pause ဖြစ်သည်'
                    : 'Auto-pauses after 7 days of inactivity'}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-medium">Real-time Sync</td>
                <td className="py-2.5 px-3">
                  {lang === 'my'
                    ? 'Admin CSV တင်သည်နှင့် User အားလုံးထံ ချက်ချင်း Sync'
                    : 'Native onSnapshot live push (50k reads/day free)'}
                </td>
                <td className="py-2.5 px-3">PostgreSQL Realtime (500MB limit)</td>
              </tr>
              <tr>
                <td className="py-2.5 px-3 font-medium">Google Admin Auth</td>
                <td className="py-2.5 px-3">
                  {lang === 'my'
                    ? 'တစ်ပါတည်း ပါဝင်ပြီး Admin Email ဖြင့် ကာကွယ်ထားသည်'
                    : 'Built-in Google Sign-In & Firestore security rules'}
                </td>
                <td className="py-2.5 px-3">Requires external OAuth setup</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
        <h1 className="text-xl font-bold text-slate-900">
          {lang === 'my'
            ? 'Safe Site ရာသီဥတု တွက်ချက်နည်း နှင့် CSV Format လမ်းညွှန်'
            : 'Safe Site Climate Derating & CSV Schema Guide'}
        </h1>
        <p className="text-sm text-slate-600 mt-1.5 max-w-3xl leading-relaxed">
          {lang === 'my'
            ? 'Solar ချပ်များ၏ Datasheet တန်ဖိုးများသည် STC (25°C) အခြေအနေတွင် တိုင်းတာထားခြင်းဖြစ်သည်။ လက်တွေ့ Site ၏ ရာသီဥတု ပူခြင်း၊ အေးခြင်းအပေါ်မူတည်၍ String တစ်ခုချင်းစီ၏ ဗို့အားပြောင်းလဲမှုကို ဤစနစ်က တွက်ချက်ပေးပါသည်။'
            : 'Module datasheets publish voltages at Standard Test Conditions (25°C cell temperature). Real-world installations experience freezing dawns and hot roofs, shifting string voltages significantly.'}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6 pt-6 border-t border-slate-100">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ThermometerSnowflake className="w-4 h-4 text-sky-700" />
              <span>
                {lang === 'my'
                  ? 'အအေးဆုံးအချိန် Voc မြင့်တက်ခြင်း (Max String Limit)'
                  : 'Cold Weather Voc Rise (Overvoltage Protection)'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'my'
                ? 'နံနက်ခင်း နေစထွက်ချိန် Inverter မနှိုးခင် Open Circuit အခြေအနေတွင် အပူချိန်အေးလေ Solar Voc ဗို့အား တက်လေဖြစ်သည်။ String တစ်ခု၏ Cold Voc သည် Inverter ခံနိုင်ရည် Max DC Voltage ထက် ကျော်လွန်ပါက Inverter ပျက်စီးနိုင်ပါသည်။'
                : 'On cold mornings before the inverter closes its DC relay, open-circuit voltage increases according to the negative Voc temperature coefficient. Cold Voc must never exceed Inverter Max DC Voltage.'}
            </p>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-xs text-slate-800 overflow-x-auto">
              Voc_cold = Voc_STC × [1 + (β_Voc / 100) × (T_min - 25)]
              <br />
              N_max = floor(V_dc_max / Voc_cold)
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ThermometerSun className="w-4 h-4 text-amber-600" />
              <span>
                {lang === 'my'
                  ? 'အပူဆုံးအချိန် Vmp ကျဆင်းခြင်း (Min String Limit)'
                  : 'Hot Roof Vmp Drop (MPPT Tracking Window)'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'my'
                ? 'နေပူပြင်းချိန် ခေါင်မိုးပေါ်ရှိ Solar ချပ်အပူချိန်သည် ပတ်ဝန်းကျင်အပူချိန်ထက် +25°C မှ +35°C ထိ ပိုမြင့်တက်ပြီး Vmp ဗို့အား ကျဆင်းသွားပါသည်။ String ရှိ Solar ချပ်နည်းလွန်းပါက Inverter MPPT Min ဗို့အားအောက် ကျဆင်းသွားနိုင်ပါသည်။'
                : 'Under peak afternoon sun, cell temperatures reach 20°C–35°C above ambient air, lowering Vmp. Too few panels in series causes string Vmp to fall below the inverter MPPT minimum.'}
            </p>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-xs text-slate-800 overflow-x-auto">
              T_cell_hot = T_ambient_max + ΔT_mounting
              <br />
              Vmp_hot = Vmp_STC × [1 + (β_Vmp / 100) × (T_cell_hot - 25)]
              <br />
              N_min = ceil(V_mppt_min / Vmp_hot)
            </div>
          </div>
        </div>
      </section>

      {/* CSV Sample Downloads & Column Reference */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {lang === 'my'
                ? 'CSV Database Sample ဖိုင်များ ဒေါင်းလုဒ်ဆွဲရန်'
                : 'Export Sample CSV Templates'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'my'
                ? 'အောက်ပါ Sample CSV ဖိုင်များကို ဒေါင်းလုဒ်ဆွဲ၍ မိမိတို့အသုံးပြုမည့် Solar / Inverter စာရင်းများ ဖြည့်သွင်းနိုင်ပါသည်။'
                : 'Download ready-to-edit CSV templates pre-populated with real module and inverter specs.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onExportSolarSample}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {labels.exportPanelSample}
            </button>
            <button
              type="button"
              onClick={onExportInverterSample}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {labels.exportInverterSample}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-slate-100 text-xs">
          <div>
            <h3 className="font-semibold text-slate-900 mb-2">
              Solar Panel CSV Columns
            </h3>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-slate-700 break-all leading-relaxed">
              {SOLAR_CSV_HEADERS.join(', ')}
            </div>
            <p className="text-slate-500 mt-2">
              {lang === 'my'
                ? 'temp_coeff_voc_pct နှင့် temp_coeff_vmp_pct တို့ကို %/°C (ဥပမာ -0.25, -0.34) ဖြင့် ထည့်သွင်းပါ။'
                : 'Provide temperature coefficients in %/°C (e.g., -0.25 for Voc, -0.34 for Vmp).'}
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-slate-900 mb-2">
              Inverter CSV Columns
            </h3>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-slate-700 break-all leading-relaxed">
              {INVERTER_CSV_HEADERS.join(', ')}
            </div>
            <p className="text-slate-500 mt-2">
              {lang === 'my'
                ? 'mppt_count (MPPT အရေအတွက်) နှင့် strings_per_mppt (MPPT တစ်ခုလျှင် String အရေအတွက်) ကို သေချာထည့်သွင်းပါ။'
                : 'Specify mppt_count, strings_per_mppt, MPPT voltage window, max_dc_voltage_v, and per-MPPT current limits.'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
