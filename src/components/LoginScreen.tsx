import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ShieldCheck, Loader2, AlertCircle } from 'lucide-react';
import { auth, googleProvider, githubProvider } from '../lib/firebase';
import { MadarLogo } from './MadarLogo';

const MARQUEE_TRAITS_ROW_1 = [
  'Add كات اي اي',
  '251 أداة ذكاء اصطناعي',
  'تحليل وترتيب البيانات',
  'تصوير وتصنيف الملفات بالكاميرا',
  'منظّم جهاز آمن دون حذف',
  'بناء متصفحات ومواقع وتطبيقات',
];

const MARQUEE_TRAITS_ROW_2 = [
  'Add كات اي اي',
  'قراءة ذكية للمستندات (OCR)',
  'معاينة آمنة قبل أي تغيير',
  'ملفات تراجع واستعادة (Undo)',
  'تصدير أرشيفات ZIP منظمة',
  'مزامنة سحابية خاصة بحسابك',
];

const MARQUEE_TRAITS_ROW_3 = [
  'Add كات اي اي',
  'استوديو كود ومعاينة Split',
  'تحليل CSV و JSON فورياً',
  'واجهة سريعة وواضحة',
  'حماية وخصوصية تامة',
  'يعمل على الهاتف والحاسوب',
];

const GoogleIcon = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83Z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24Z" />
    <path fill="#FBBC05" d="M5.29 14.3a7.22 7.22 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4.01-3.1Z" />
    <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44A11.95 11.95 0 0 0 12 0 12 12 0 0 0 1.28 6.6l4.01 3.1C6.23 6.86 8.88 4.75 12 4.75Z" />
  </svg>
);

const GitHubIcon = () => (
  <svg className="w-5 h-5 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.55v-2.1c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a10.9 10.9 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.83 1.19 3.09 0 4.41-2.7 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.66.8.55A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);

const MarqueeRibbon: React.FC<{
  items: string[];
  animationClass: string;
  emphasis?: boolean;
}> = ({ items, animationClass, emphasis = false }) => {
  const repeated = [...items, ...items, ...items, ...items];
  return (
    <div dir="ltr" className="w-full overflow-hidden py-3 select-none pointer-events-none">
      <div className={animationClass}>
        {repeated.map((label, idx) => (
          <div
            key={`${label}-${idx}`}
            dir="rtl"
            className={`flex items-center gap-3.5 px-7 shrink-0 whitespace-nowrap ${
              emphasis
                ? 'text-[var(--text-primary)] text-2xl sm:text-3xl font-display font-bold tracking-tight'
                : 'text-[var(--text-muted)] text-lg sm:text-xl font-display font-medium'
            }`}
          >
            <MadarLogo size={emphasis ? 32 : 24} className="shrink-0" />
            <span>{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const LoginScreen: React.FC = () => {
  const [loadingProvider, setLoadingProvider] = useState<'google' | 'github' | null>(null);
  const [error, setError] = useState('');

  const handleSignIn = async (provider: 'google' | 'github') => {
    setError('');
    setLoadingProvider(provider);
    try {
      await signInWithPopup(auth, provider === 'google' ? googleProvider : githubProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('تم إغلاق نافذة تسجيل الدخول قبل الإتمام.');
      } else if (code === 'auth/popup-blocked') {
        setError('قام المتصفح بحظر النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة ثم المحاولة مرة أخرى.');
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          provider === 'github'
            ? 'تسجيل الدخول عبر GitHub غير مفعّل حالياً. يمكنك الدخول الآن بحساب Google مباشرة.'
            : 'مزود تسجيل الدخول هذا غير مفعّل حالياً.'
        );
      } else if (code === 'auth/account-exists-with-different-credential') {
        setError('هذا البريد الإلكتروني مسجّل بالفعل باستخدام مزوّد دخول آخر (جرّب Google أو GitHub).');
      } else if (code === 'auth/unauthorized-domain') {
        setError('نطاق هذا الموقع غير مُضاف ضمن النطاقات المصرح بها.');
      } else {
        setError('تعذّر إتمام تسجيل الدخول حالياً. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setLoadingProvider(null);
    }
  };

  return (
    <div className="min-h-screen w-full relative overflow-hidden app-canvas flex items-center justify-center p-4">
      {/* Subtle matte typographic ribbons behind the centered card (zero neon glow) */}
      <div
        className="absolute inset-0 flex flex-col justify-center gap-6 sm:gap-8 -rotate-2 scale-[1.06] pointer-events-none opacity-85"
        aria-hidden="true"
      >
        <div className="border-y border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <MarqueeRibbon items={MARQUEE_TRAITS_ROW_1} animationClass="animate-marquee-left" />
        </div>
        <div className="border-y border-[var(--border-strong)] bg-[var(--bg-subtle)]">
          <MarqueeRibbon
            items={MARQUEE_TRAITS_ROW_2}
            animationClass="animate-marquee-right"
            emphasis
          />
        </div>
        <div className="border-y border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <MarqueeRibbon items={MARQUEE_TRAITS_ROW_3} animationClass="animate-marquee-slow" />
        </div>
      </div>

      {/* Centered clean matte login card */}
      <main className="relative z-10 w-full max-w-[370px] animate-card-reveal">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_24px_56px_-18px_rgba(0,0,0,0.42)] p-7 sm:p-8 space-y-6">
          <div className="text-center space-y-2.5">
            <div className="inline-flex items-center justify-center">
              <MadarLogo size={46} />
            </div>
            <h1 className="text-2xl font-display font-bold tracking-tight text-[var(--text-primary)]">
              Add كات اي اي
            </h1>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              251 أداة ذكاء اصطناعي لتحليل البيانات، تصوير وترتيب الملفات بأمان، وبناء الويب والتطبيقات
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={() => handleSignIn('google')}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-[var(--radius-md)] btn-primary text-[13px] font-semibold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
            >
              {loadingProvider === 'google' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GoogleIcon />
              )}
              <span>المتابعة بحساب Google</span>
            </button>

            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={() => handleSignIn('github')}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-[var(--radius-md)] btn-secondary text-[13px] font-semibold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
            >
              {loadingProvider === 'github' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GitHubIcon />
              )}
              <span>المتابعة بحساب GitHub</span>
            </button>
          </div>

          {error && (
            <div className="rounded-[var(--radius-md)] border border-rose-500/35 bg-rose-500/8 p-3 text-xs leading-relaxed text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-4 border-t border-[var(--border-hairline)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>دخول آمن · مفضلتك ومشاريعك محفوظة بحسابك</span>
          </div>
        </div>
      </main>
    </div>
  );
};
