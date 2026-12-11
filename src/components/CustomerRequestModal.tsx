import React, { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { submitEquipmentRequestCloud } from '../services/cloudSync';
import { isStaticHostedFrontend, resolveApiUrl } from '../services/licenseVerifier';
import {
  ActivatedLicense,
  EquipmentRequestType,
  Language,
  SiteBranding,
} from '../types/solar';
import { getDeviceLabel, getOrCreateDeviceId } from '../utils/device';
import { PreparedAttachment, prepareCustomerAttachment } from '../utils/requestUpload';

interface CustomerRequestModalProps {
  open: boolean;
  lang: Language;
  branding: SiteBranding;
  activatedLicense: ActivatedLicense | null;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

export const CustomerRequestModal: React.FC<CustomerRequestModalProps> = ({
  open,
  lang,
  branding,
  activatedLicense,
  onClose,
  onSubmitted,
}) => {
  const [requestType, setRequestType] = useState<EquipmentRequestType>('solar_panel');
  const [brandModel, setBrandModel] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [messageText, setMessageText] = useState('');
  const [attachment, setAttachment] = useState<PreparedAttachment | null>(null);
  const [preparingFile, setPreparingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setPreparingFile(true);
    try {
      const prepared = await prepareCustomerAttachment(file);
      setAttachment(prepared);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process file.');
    } finally {
      setPreparingFile(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedBrand = brandModel.trim();
    if (!trimmedBrand) {
      setError(
        lang === 'my'
          ? 'လိုချင်သော Solar Panel / Inverter Brand နှင့် Model အမည် ထည့်ပေးပါ။'
          : 'Please enter the Brand & Model name.'
      );
      return;
    }

    setSubmitting(true);
    const deviceId = getOrCreateDeviceId();
    const deviceLabel = getDeviceLabel();
    const cleanCustomerName = customerName.trim().slice(0, 80);
    const cleanMessage = messageText.trim().slice(0, 1200);

    try {
      const requestId = await submitEquipmentRequestCloud({
        requestType,
        brandModel: trimmedBrand,
        messageText: cleanMessage,
        customerName: cleanCustomerName,
        licenseKeyId: activatedLicense?.keyId || '',
        planName: activatedLicense?.planName || '',
        deviceId,
        deviceLabel,
        attachmentName: attachment?.attachmentName || '',
        attachmentMime: attachment?.attachmentMime || '',
        attachmentDataUrl: attachment?.attachmentDataUrl || '',
      });

      // Attempt immediate Telegram Bot notification (same-origin on AI Studio or configured backendApiUrl)
      const directEndpoint = !isStaticHostedFrontend()
        ? resolveApiUrl('/api/requests/notify')
        : branding.backendApiUrl
          ? `${branding.backendApiUrl.replace(/\/+$/, '')}/api/requests/notify`
          : '';

      if (directEndpoint) {
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 5000);
          await fetch(directEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              requestId,
              requestType,
              brandModel: trimmedBrand,
              messageText: cleanMessage,
              customerName: cleanCustomerName,
              licenseKeyId: activatedLicense?.keyId || '',
              planName: activatedLicense?.planName || '',
              deviceLabel,
              attachmentName: attachment?.attachmentName || '',
              attachmentMime: attachment?.attachmentMime || '',
              attachmentDataUrl: attachment?.attachmentDataUrl || '',
            }),
          });
          window.clearTimeout(timer);
        } catch {
          // Non-blocking: Cloud Firestore already holds the request for Admin Panel & automatic Telegram sync
        }
      }

      setBrandModel('');
      setMessageText('');
      setAttachment(null);
      onClose();
      onSubmitted(
        lang === 'my'
          ? 'Admin Panel နှင့် Telegram Bot ထံသို့ တောင်းဆိုချက် ပေးပို့ပြီးပါပြီ။'
          : 'Your brand/datasheet request has been sent to Admin & Telegram Bot.'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'my'
            ? 'ပေးပို့၍ မရပါ။ အင်တာနက်စစ်ဆေးပြီး ပြန်ကြိုးစားပါ။'
            : 'Failed to submit request.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 sticky top-0 bg-white z-10">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {lang === 'my'
                ? 'Admin ထံ Brand / Datasheet အသစ်တောင်းဆိုရန်'
                : 'Request Solar Brand or Datasheet'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'my'
                ? 'လိုချင်သော Panel / Inverter PDF၊ ဓာတ်ပုံ (သို့) စာရိုက်ပို့ပါက Admin နှင့် Bot တွင် Noti တက်ပါမည်။'
                : 'Send a PDF, photo, or note so Admin can review and add it to the Cloud catalog.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {activatedLicense && (
            <div className="px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                {activatedLicense.planName}
              </span>
              <span className="font-mono text-[11px]">Key ID: {activatedLicense.keyId}</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-red-800">
              {error}
            </div>
          )}

          {/* Type Selector */}
          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 block">
              {lang === 'my' ? 'အမျိုးအစား ရွေးပါ' : 'Equipment Type'}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['solar_panel', lang === 'my' ? 'Solar Panel' : 'Solar Panel'],
                  ['inverter', lang === 'my' ? 'Inverter' : 'Inverter'],
                  ['other', lang === 'my' ? 'နှစ်မျိုးလုံး / အခြား' : 'Both / Other'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setRequestType(value)}
                  className={`py-2 px-2.5 rounded-md border font-medium transition-colors ${
                    requestType === value
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">
              {lang === 'my' ? 'Brand နှင့် Model အမည် *' : 'Brand & Model Name *'}
            </span>
            <input
              type="text"
              maxLength={120}
              required
              value={brandModel}
              onChange={(e) => setBrandModel(e.target.value)}
              placeholder={
                requestType === 'inverter'
                  ? 'e.g. Deye SUN-12K-SG04LP3-EU'
                  : 'e.g. Longi Hi-MO 6 585W'
              }
              className="w-full h-9 px-3 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">
              {lang === 'my'
                ? 'အမည် / Viber ဖုန်းနံပါတ် (Optional)'
                : 'Your Name / Viber Phone (Optional)'}
            </span>
            <input
              type="text"
              maxLength={80}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={lang === 'my' ? 'ဥပမာ Ko Kyaw (0979...)' : 'Optional name or contact'}
              className="w-full h-9 px-3 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-amber-600"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">
              {lang === 'my'
                ? 'စာရိုက်ပို့ရန် / Spec အသေးစိတ် (Voc, Vmp, Watt...)'
                : 'Message / Electrical Specs Note'}
            </span>
            <textarea
              rows={3}
              maxLength={1200}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder={
                lang === 'my'
                  ? 'ထည့်ပေးစေချင်သော Watt / Voc / Vmp / MPPT Range စသည်ဖြင့် စာရိုက်ပို့နိုင်ပါသည်...'
                  : 'Type specs, wattages, or notes for Admin...'
              }
              className="w-full p-3 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-amber-600 resize-y"
            />
          </label>

          {/* PDF or Photo Upload */}
          <div className="space-y-2">
            <span className="font-semibold text-slate-700 block">
              {lang === 'my'
                ? 'PDF Datasheet (သို့) ဓာတ်ပုံ ပူးတွဲပို့ရန် (Optional)'
                : 'Attach Datasheet PDF or Photo (Optional)'}
            </span>

            {!attachment ? (
              <label className="flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors text-center">
                <Paperclip className="w-5 h-5 text-amber-600" />
                <span className="font-medium text-slate-800">
                  {preparingFile
                    ? lang === 'my'
                      ? 'ဖိုင်ပြင်ဆင်နေသည်...'
                      : 'Preparing file...'
                    : lang === 'my'
                      ? 'PDF ဖိုင် (သို့) ဓာတ်ပုံ ရွေးရန်နှိပ်ပါ'
                      : 'Tap to upload PDF or Photo (JPG / PNG / WebP)'}
                </span>
                <span className="text-[11px] text-slate-500">
                  {lang === 'my'
                    ? 'ဓာတ်ပုံ Auto-Compress လုပ်ပေးပါမည် · PDF အများဆုံး 520 KB'
                    : 'Photos auto-compressed · PDF max ~520 KB'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleFileChange}
                  disabled={preparingFile}
                  className="hidden"
                />
              </label>
            ) : (
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {attachment.attachmentMime === 'application/pdf' ? (
                      <FileText className="w-4 h-4 text-red-600 shrink-0" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />
                    )}
                    <span className="font-medium text-slate-800 truncate">
                      {attachment.attachmentName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-red-700 border border-red-200 rounded bg-white hover:bg-red-50 shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                </div>
                {attachment.attachmentMime !== 'application/pdf' && (
                  <img
                    src={attachment.attachmentDataUrl}
                    alt={attachment.attachmentName}
                    className="max-h-40 rounded border border-slate-200 object-contain mx-auto bg-white"
                  />
                )}
              </div>
            )}
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
            >
              {lang === 'my' ? 'ပိတ်မည်' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting || preparingFile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting
                ? lang === 'my'
                  ? 'ပေးပို့နေသည်...'
                  : 'Sending...'
                : lang === 'my'
                  ? 'Admin ထံ ပေးပို့မည်'
                  : 'Send Request to Admin'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
