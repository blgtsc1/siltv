import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  MailCheck,
  Play,
  UserPlus,
} from 'lucide-react';
import { SilTvLogo } from '@/components/SilTvLogo';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import defaultBackdrop from '@/assets/images/auth_backdrop_1794887946576.jpg';

type AuthTab = 'login' | 'register' | 'forgot';

export const AuthPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { firebaseUser, signInGoogle, signInEmail, registerEmail, resetPassword } = useAuth();
  const { authPublic, branding, paymentsConfig, t } = useAppConfig();

  const resolveInitialTab = (pathname: string): AuthTab => {
    if (pathname.includes('forgot-password')) return 'forgot';
    if (pathname.includes('register')) return 'register';
    return 'login';
  };

  const [tab, setTab] = useState<AuthTab>(() => resolveInitialTab(location.pathname));
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setTab(resolveInitialTab(location.pathname));
    setFieldErrors({});
    setInfoMessage(null);
  }, [location.pathname]);

  useEffect(() => {
    if (firebaseUser) {
      navigate('/', { replace: true });
    }
  }, [firebaseUser, navigate]);

  const mapFirebaseError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : '';
    if (!code && msg) return msg;
    switch (code) {
      case 'auth/invalid-email':
        return 'Adresa de email nu este validă.';
      case 'auth/email-already-in-use':
        return 'Există deja un cont cu această adresă de email. Folosește tabul Autentificare.';
      case 'auth/weak-password':
        return `Parola este prea slabă. Folosește cel puțin ${authPublic.minPasswordLength || 6} caractere.`;
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Email sau parolă incorectă.';
      case 'auth/user-not-found':
        return 'Nu există niciun cont asociat cu acest email.';
      case 'auth/operation-not-allowed':
        return 'Autentificarea cu Email și Parolă trebuie activată în Firebase Console (Authentication → Sign-in method → Email/Password). Poți folosi între timp autentificarea cu Google (Gmail).';
      case 'auth/too-many-requests':
        return 'Prea multe încercări eșuate. Încearcă din nou mai târziu.';
      case 'auth/popup-closed-by-user':
        return 'Autentificarea cu Google a fost anulată.';
      default:
        return msg || 'A apărut o eroare la autentificare. Verifică datele și reîncearcă.';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setInfoMessage(null);

    const errs: Record<string, string> = {};
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errs.email = 'Introdu o adresă de email validă.';
    }

    const minLen = Math.max(6, authPublic.minPasswordLength || 6);
    if (tab !== 'forgot') {
      if (!password) {
        errs.password = 'Introdu parola.';
      } else if (tab === 'register' && password.length < minLen) {
        errs.password = `Parola trebuie să aibă cel puțin ${minLen} caractere.`;
      }
    }
    if (tab === 'register') {
      if (!displayName.trim()) {
        errs.displayName = 'Introdu numele tău.';
      }
      if (password !== confirmPassword) {
        errs.confirmPassword = 'Parolele nu coincid.';
      }
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setBusy(true);
    try {
      if (tab === 'forgot') {
        await resetPassword(cleanEmail);
        setInfoMessage(
          'Ți-am trimis instrucțiunile de resetare a parolei pe email (inclusiv notificarea de la admin@siltv.eu). Verifică Inbox și folderul Spam.'
        );
        return;
      }

      if (tab === 'register') {
        await registerEmail(cleanEmail, password, displayName.trim());
        navigate('/plans', { replace: true });
        return;
      }

      await signInEmail(cleanEmail, password);
      navigate('/', { replace: true });
    } catch (err: unknown) {
      setFieldErrors({ form: mapFirebaseError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setFieldErrors({});
    setInfoMessage(null);
    setBusy(true);
    try {
      await signInGoogle();
      navigate('/', { replace: true });
    } catch (err: unknown) {
      setFieldErrors({ form: mapFirebaseError(err) });
    } finally {
      setBusy(false);
    }
  };

  const bgUrl = branding.authBackgroundUrl || defaultBackdrop;
  const previewSec = paymentsConfig.previewSeconds || 20;

  return (
    <div className="min-h-screen bg-[#090C12] text-[#E6EAF2] flex flex-col lg:flex-row">
      {/* Left Panel */}
      <aside className="relative lg:w-[540px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#0D111A] flex flex-col justify-between p-8 lg:p-12 overflow-hidden">
        <img
          src={bgUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090C12] via-[#0D111A]/85 to-[#0D111A]/75 pointer-events-none" />

        <div className="relative z-10 space-y-8">
          <Link to="/" className="inline-flex">
            <SilTvLogo size={36} showName />
          </Link>

          <div className="space-y-3 max-w-md">
            <h1 className="text-3xl lg:text-4xl font-semibold tracking-tight leading-tight text-white">
              {t('auth.leftTitle', 'Televiziunea ta, organizată inteligent')}
            </h1>
            <p className="text-sm lg:text-base text-slate-400 leading-relaxed">
              Creează-ți cont cu Google (Gmail) sau Email și Parolă. Poți testa gratuit fiecare post timp de {previewSec} secunde înainte de activarea abonamentului.
            </p>
          </div>

          <ul className="space-y-3 text-sm">
            {[
              `Test gratuit ${previewSec} secunde pe fiecare post TV, film și serial`,
              'Înregistrare rapidă cu Gmail sau Email și Parolă',
              'Plată flexibilă prin Stripe, PayPal și activare rapidă din cont',
            ].map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" />
                </span>
                <span className="text-slate-200">{item}</span>
              </li>
            ))}
          </ul>

          <div className="pt-2">
            <Link
              to="/live"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-sm font-medium text-white transition-colors"
            >
              <Play className="w-4 h-4 text-[#38BDF8]" />
              Testează {previewSec} secunde fără cont
            </Link>
          </div>
        </div>

        <div className="relative z-10 pt-8 mt-8 border-t border-white/10 space-y-2">
          <p className="text-xs text-slate-400">{t('auth.disclaimer')}</p>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <Link to="/terms" className="hover:text-white underline-offset-4 hover:underline">
              Termeni de utilizare
            </Link>
            <Link to="/privacy" className="hover:text-white underline-offset-4 hover:underline">
              Confidențialitate
            </Link>
            <Link to="/contact" className="hover:text-white underline-offset-4 hover:underline">
              Contact
            </Link>
          </div>
        </div>
      </aside>

      {/* Right Card Area */}
      <main className="flex-1 flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-[420px] bg-[#0D111A] border border-white/10 rounded-2xl p-6 sm:p-7 space-y-5 shadow-2xl">
          {tab !== 'forgot' ? (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[#111622] border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setFieldErrors({});
                  setInfoMessage(null);
                }}
                className={`min-h-[40px] py-2 text-center text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 ${
                  tab === 'login'
                    ? 'bg-[#38BDF8] text-[#090C12]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Autentificare
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setFieldErrors({});
                  setInfoMessage(null);
                }}
                className={`min-h-[40px] py-2 text-center text-xs font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 ${
                  tab === 'register'
                    ? 'bg-[#38BDF8] text-[#090C12]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Înregistrare
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#38BDF8]">
                <KeyRound className="w-4 h-4" />
                <span>Recuperare acces</span>
              </div>
              <h2 className="text-lg font-semibold text-white">Resetare parolă</h2>
              <p className="text-xs text-slate-400">
                Introdu adresa de email asociată contului tău pentru a primi linkul și notificarea de resetare.
              </p>
            </div>
          )}

          {tab !== 'forgot' && authPublic.googleEnabled && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full h-11 rounded-xl bg-white text-[#090C12] font-semibold text-sm flex items-center justify-center gap-2.5 hover:bg-slate-100 transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                {tab === 'register' ? 'Înregistrează-te cu Google (Gmail)' : 'Continuă cu Google (Gmail)'}
              </button>

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="h-px flex-1 bg-white/10" />
                <span>sau cu email și parolă</span>
                <span className="h-px flex-1 bg-white/10" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {tab === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-400 mb-1">
                  Nume afișat
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="ex: Andrei Popescu"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#111622] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:border-[#38BDF8] focus:outline-none"
                />
                {fieldErrors.displayName && (
                  <p className="text-xs text-red-400 mt-1">{fieldErrors.displayName}</p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-400 mb-1">
                Adresă de email
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nume@gmail.com"
                className="w-full h-11 px-3.5 rounded-xl bg-[#111622] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
              {fieldErrors.email && (
                <p className="text-xs text-red-400 mt-1">{fieldErrors.email}</p>
              )}
            </div>

            {tab !== 'forgot' && (
              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-400 mb-1">
                  Parolă
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[#111622] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:border-[#38BDF8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label="Arată sau ascunde parola"
                    className="absolute right-2.5 top-2.5 min-w-[28px] min-h-[28px] flex items-center justify-center text-slate-400 hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="text-xs text-red-400 mt-1">{fieldErrors.password}</p>
                )}
              </div>
            )}

            {tab === 'register' && (
              <div>
                <label htmlFor="auth-confirm-password" className="block text-xs font-medium text-slate-400 mb-1">
                  Confirmă parola
                </label>
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#111622] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:border-[#38BDF8] focus:outline-none"
                />
                {fieldErrors.confirmPassword && (
                  <p className="text-xs text-red-400 mt-1">{fieldErrors.confirmPassword}</p>
                )}
              </div>
            )}

            {fieldErrors.form && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 leading-relaxed">
                {fieldErrors.form}
              </div>
            )}

            {infoMessage && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-start gap-2 leading-relaxed">
                <MailCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-xl bg-[#38BDF8] text-[#090C12] text-sm font-bold hover:brightness-110 transition disabled:opacity-50"
            >
              {busy
                ? 'Se procesează...'
                : tab === 'forgot'
                  ? 'Trimite email de resetare'
                  : tab === 'register'
                    ? 'Creează cont SilTV'
                    : 'Intră în cont'}
            </button>
          </form>

          <div className="flex items-center justify-between text-xs text-slate-400 pt-1 border-t border-white/10">
            {tab === 'login' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setTab('forgot');
                    setFieldErrors({});
                    setInfoMessage(null);
                  }}
                  className="hover:text-white transition-colors"
                >
                  Ai uitat parola?
                </button>
                <Link to="/live" className="text-[#38BDF8] hover:underline">
                  Test {previewSec}s fără cont
                </Link>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setFieldErrors({});
                    setInfoMessage(null);
                  }}
                  className="hover:text-white transition-colors"
                >
                  Înapoi la Autentificare
                </button>
                <Link to="/live" className="text-[#38BDF8] hover:underline">
                  Test {previewSec}s fără cont
                </Link>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
