import React from 'react';
import { Calculator, Clock, Home, Layers } from 'lucide-react';
import { pickLang } from '../i18n/translations';
import { Language } from '../types/solar';

export type ComingSoonFeature = 'load' | 'ground-mount' | 'roof-mount';

interface ComingSoonViewProps {
  feature: ComingSoonFeature;
  lang: Language;
}

export const ComingSoonView: React.FC<ComingSoonViewProps> = ({ feature, lang }) => {
  const config =
    feature === 'ground-mount'
      ? {
          icon: Layers,
          title: pickLang(
            lang,
            'Mounting System (Ground Mount)',
            'Mounting System (Ground Mount)',
            '地面支架系统 (Ground Mount)'
          ),
          description: pickLang(
            lang,
            'The Ground Mount mounting system calculator is coming soon in a future update.',
            'Mounting System (Ground Mount) လုပ်ဆောင်ချက်ကို မကြာမီ ထည့်သွင်းပေးသွားပါမည်။',
            '地面支架系统（Ground Mount）计算功能将在后续更新中推出，敬请期待。'
          ),
        }
      : feature === 'roof-mount'
        ? {
            icon: Home,
            title: pickLang(lang, 'Roof Mount', 'Roof Mount', '屋顶支架系统 (Roof Mount)'),
            description: pickLang(
              lang,
              'The Roof Mount mounting system calculator is coming soon in a future update.',
              'Roof Mount လုပ်ဆောင်ချက်ကို မကြာမီ ထည့်သွင်းပေးသွားပါမည်။',
              '屋顶支架系统（Roof Mount）计算功能将在后续更新中推出，敬请期待。'
            ),
          }
        : {
            icon: Calculator,
            title: pickLang(lang, 'Load Calculator', 'Load Calculator', '负载计算器'),
            description: pickLang(
              lang,
              'The Load Calculator feature is coming soon in a future update.',
              'Load Calculator လုပ်ဆောင်ချက်ကို မကြာမီ ထည့်သွင်းပေးသွားပါမည်။',
              '负载计算器功能将在后续更新中推出，敬请期待。'
            ),
          };

  const Icon = config.icon;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 sm:p-14 text-center max-w-3xl mx-auto my-4 sm:my-8">
      <div className="w-14 h-14 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-400 flex items-center justify-center mx-auto">
        <Icon className="w-7 h-7" />
      </div>

      <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{pickLang(lang, 'Coming Soon', 'မကြာမီ လာမည်', '即将推出')}</span>
      </div>

      <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
        {config.title}
      </h1>

      <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
        {config.description}
      </p>
    </section>
  );
};
