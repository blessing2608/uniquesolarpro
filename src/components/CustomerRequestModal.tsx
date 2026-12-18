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
import { pickLang } from '../i18n/translations';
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
        pickLang(
          lang,
          'Please enter the Brand & Model name.',
          'လိုချင်သော Solar Panel / Inverter Brand နှင့် Model အမည် ထည့်ပေးပါ။',
          '请输入所需光伏组件或逆变器的品牌和型号名称。'
        )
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
        pickLang(
          lang,
          'Your brand/datasheet request has been sent to Admin & Telegram Bot.',
          'Admin Panel နှင့် Telegram Bot ထံသို့ တောင်းဆိုချက် ပေးပို့ပြီးပါပြီ။',
          '您的品牌 / 规格书申请已发送至管理员和 Telegram 机器人。'
        )
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : pickLang(
              lang,
              'Failed to submit request.',
              'ပေးပို့၍ မရပါ။ အင်တာနက်စစ်ဆေးပြီး ပြန်ကြိုးစားပါ။',
              '提交失败，请检查网络连接后重试。'
            )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto text-slate-900 dark:text-slate-100">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 sticky top-0 bg-white dark:bg-slate-900 z-10">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {pickLang(
                lang,
                'Request Solar Brand or Datasheet',
                'Admin ထံ Brand / Datasheet အသစ်တောင်းဆိုရန်',
                '申请添加新品牌 / 规格书'
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {pickLang(
                lang,
                'Send a PDF, photo, or note so Admin can review and add it to the Cloud catalog.',
                'လိုချင်သော Panel / Inverter PDF၊ ဓာတ်ပုံ (သို့) စာရိုက်ပို့ပါက Admin နှင့် Bot တွင် Noti တက်ပါမည်။',
                '可上传规格书 PDF、铭牌照片或填写参数说明，管理员将审核并添加至云端目录。'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {activatedLicense && (
            <div className="px-3 py-2 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                {activatedLicense.planName}
              </span>
              <span className="font-mono text-[11px]">Key ID: {activatedLicense.keyId}</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-200">
              {error}
            </div>
          )}

          {/* Type Selector */}
          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 dark:text-slate-300 block">
              {pickLang(lang, 'Equipment Type', 'အမျိုးအစား ရွေးပါ', '设备类型')}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['solar_panel', pickLang(lang, 'Solar Panel', 'Solar Panel', '光伏组件')],
                  ['inverter', pickLang(lang, 'Inverter', 'Inverter', '逆变器')],
                  ['other', pickLang(lang, 'Both / Other', 'နှစ်မျိုးလုံး / အခြား', '组件及逆变器 / 其他')],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setRequestType(value)}
                  className={`py-2 px-2.5 rounded-md border font-medium transition-colors ${
                    requestType === value
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {pickLang(lang, 'Brand & Model Name *', 'Brand နှင့် Model အမည် *', '品牌与型号名称 *')}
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
              className="w-full h-9 px-3 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {pickLang(
                lang,
                'Your Name / Viber Phone (Optional)',
                'အမည် / Viber ဖုန်းနံပါတ် (Optional)',
                '您的姓名 / 联系方式（选填）'
              )}
            </span>
            <input
              type="text"
              maxLength={80}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={pickLang(
                lang,
                'Optional name or contact',
                'ဥပမာ Ko Kyaw (0979...)',
                '选填姓名或联系电话'
              )}
              className="w-full h-9 px-3 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-amber-600 dark:focus:border-amber-500"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {pickLang(
                lang,
                'Message / Electrical Specs Note',
                'စာရိုက်ပို့ရန် / Spec အသေးစိတ် (Voc, Vmp, Watt...)',
                '留言 / 电气规格备注（Voc、Vmp、功率等）'
              )}
            </span>
            <textarea
              rows={3}
              maxLength={1200}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder={pickLang(
                lang,
                'Type specs, wattages, or notes for Admin...',
                'ထည့်ပေးစေချင်သော Watt / Voc / Vmp / MPPT Range စသည်ဖြင့် စာရိုက်ပို့နိုင်ပါသည်...',
                '可输入功率、Voc、Vmp、MPPT 电压范围或备注说明...'
              )}
              className="w-full p-3 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-amber-600 dark:focus:border-amber-500 resize-y"
            />
          </label>

          {/* PDF or Photo Upload */}
          <div className="space-y-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300 block">
              {pickLang(
                lang,
                'Attach Datasheet PDF or Photo (Optional)',
                'PDF Datasheet (သို့) ဓာတ်ပုံ ပူးတွဲပို့ရန် (Optional)',
                '上传规格书 PDF 或铭牌照片（选填）'
              )}
            </span>

            {!attachment ? (
              <label className="flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100/70 dark:hover:bg-slate-800 cursor-pointer transition-colors text-center">
                <Paperclip className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {preparingFile
                    ? pickLang(lang, 'Preparing file...', 'ဖိုင်ပြင်ဆင်နေသည်...', '正在处理文件...')
                    : pickLang(
                        lang,
                        'Tap to upload PDF or Photo (JPG / PNG / WebP)',
                        'PDF ဖိုင် (သို့) ဓာတ်ပုံ ရွေးရန်နှိပ်ပါ',
                        '点击选择 PDF 文件或照片 (JPG / PNG / WebP)'
                      )}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {pickLang(
                    lang,
                    'Photos auto-compressed · PDF max ~520 KB',
                    'ဓာတ်ပုံ Auto-Compress လုပ်ပေးပါမည် · PDF အများဆုံး 520 KB',
                    '图片将自动压缩 · PDF 最大约 520 KB'
                  )}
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
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {attachment.attachmentMime === 'application/pdf' ? (
                      <FileText className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    )}
                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                      {attachment.attachmentName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/70 rounded bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/60 shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                </div>
                {attachment.attachmentMime !== 'application/pdf' && (
                  <img
                    src={attachment.attachmentDataUrl}
                    alt={attachment.attachmentName}
                    className="max-h-40 rounded border border-slate-200 dark:border-slate-700 object-contain mx-auto bg-white dark:bg-slate-900"
                  />
                )}
              </div>
            )}
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              {pickLang(lang, 'Cancel', 'ပိတ်မည်', '取消')}
            </button>
            <button
              type="submit"
              disabled={submitting || preparingFile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting
                ? pickLang(lang, 'Sending...', 'ပေးပို့နေသည်...', '正在发送...')
                : pickLang(lang, 'Send Request to Admin', 'Admin ထံ ပေးပို့မည်', '发送申请给管理员')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
