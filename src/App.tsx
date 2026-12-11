import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, BarChart3, Camera, Check, ChevronDown,
  CircleHelp, Clock3, Droplets, Flame, Footprints, Globe2, History, Leaf, LogOut, Menu, Moon,
  Plus, ScanLine, Search, Settings2, ShieldCheck, Sparkles, Sun, Target, Upload, UserRound,
  Utensils, X,
} from 'lucide-react';
import { calculateBMI, createWeeklyPlan, getDayTotals, getNutritionSummary, getTodayKey, getTodayMeals } from './nutrition';
import { translatePlanFood } from './plan-food-translations';
import { languages, translate, type LanguageCode } from './translations';
import type { FoodAnalysis, MealEntry, MealType, UserProfile } from './types';

type View = 'dashboard' | 'history' | 'plan' | 'tools' | 'profile';
type AuthMode = 'login' | 'register';
type Page = 'landing' | 'auth' | 'onboarding' | 'app';

function api<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(path, { ...options, headers }).then(async (response) => {
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
    return body as T;
  });
}

function formatGreetingDate(date: Date, language: string): string {
  if (language === 'uz') {
    const weekdays = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
    const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
    return `${date.getDate()}-${months[date.getMonth()]}, ${weekdays[date.getDay()]}`;
  }
  return new Intl.DateTimeFormat(language, { weekday: 'long', month: 'long', day: 'numeric' }).format(date);
}

function localizeApiError(message: string, t: (key: Parameters<typeof translate>[1]) => string): string {
  const messages: Record<string, Parameters<typeof translate>[1]> = {
    'Enter a valid email address.': 'invalidEmail',
    'Password must be at least 8 characters.': 'passwordTooShort',
    'An account with this email already exists.': 'emailInUse',
    'Email or password is incorrect.': 'invalidCredentials',
    'Please sign in again.': 'signInAgain',
    'Profile data is invalid.': 'invalidDetails',
    'User data could not be loaded': 'databaseConnectionError',
    'Database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.': 'databaseNotConfigured',
    'AI scanning is not configured. Set GEMINI_API_KEY in the server environment.': 'aiNotConfigured',
    'Choose a food photo to analyze.': 'photoRequired',
    'Use a JPG, PNG, WebP, or HEIC image.': 'invalidImageType',
    'Food weight must be between 1 and 3000 grams.': 'invalidWeight',
    'The image data is invalid or too large.': 'invalidImageData',
    'Food analysis failed. Please try again.': 'genericAnalysisError',
    'The AI returned no food analysis.': 'noFoodAnalysis',
    'The AI response could not be read. Please try again.': 'unreadableResponse',
    'Admin access is not configured on this server.': 'adminNotConfigured',
    'Admin access denied.': 'adminInvalid',
    'Could not load users.': 'loadUsersError',
  };
  return t(messages[message] || 'connectionError');
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a className="brand" href="/" aria-label="CALORIEST AI">
      <img src="/favicon.png" alt="" className="brand-mark" />
      {!compact && <span>Caloriest <span className="brand-ai">AI</span></span>}
    </a>
  );
}

function LanguageSelect({ value, onChange, label }: { value: LanguageCode; onChange: (value: LanguageCode) => void; label: string }) {
  return (
    <label className="language-control">
      <Globe2 size={16} aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as LanguageCode)} aria-label={label}>
        {languages.map((language) => <option value={language.code} key={language.code}>{language.name}</option>)}
      </select>
      <ChevronDown size={14} className="select-chevron" aria-hidden="true" />
    </label>
  );
}

function ThemeButton({ dark, onClick, label }: { dark: boolean; onClick: () => void; label: string }) {
  return (
    <button className="icon-button theme-toggle" onClick={onClick} aria-label={label} title={label}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

function withTodaysActivity(profile: UserProfile): UserProfile {
  const activity = profile.dailyLogs?.[getTodayKey()] || { water: 0, steps: 0 };
  return { ...profile, water: activity.water, steps: activity.steps };
}

function App() {
  const [language, setLanguage] = useState<LanguageCode>(() =>
    (localStorage.getItem('caloriest-language') as LanguageCode) || 'ru',
  );
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('caloriest-theme');
    return saved ? saved === 'dark' : true;
  });
  const [page, setPage] = useState<Page>('landing');
  const [view, setView] = useState<View>('dashboard');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState(() => localStorage.getItem('caloriest-session') || '');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [apkUrl, setApkUrl] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  const t = useCallback((key: Parameters<typeof translate>[1]) => translate(language, key), [language]);
  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3800);
  }, []);

  useEffect(() => {
    localStorage.setItem('caloriest-language', language);
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('caloriest-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    let active = true;
    api<{ apkReleaseUrl: string }>('/api/config')
      .then((config) => { if (active) setApkUrl(config.apkReleaseUrl); })
      .catch(() => { if (active) setApkUrl(''); });
    const savedToken = localStorage.getItem('caloriest-session');
    if (!savedToken) {
      setLoading(false);
      return () => { active = false; };
    }
    api<{ user: UserProfile }>('/api/profile', {}, savedToken)
      .then(({ user: savedUser }) => {
        if (!active) return;
        setToken(savedToken);
        setUser(withTodaysActivity(savedUser));
        setLanguage((savedUser.language as LanguageCode) || (localStorage.getItem('caloriest-language') as LanguageCode) || 'ru');
        setPage(savedUser.onboardingComplete ? 'app' : 'onboarding');
      })
      .catch(() => {
        localStorage.removeItem('caloriest-session');
        if (active) setToken('');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user || !token || !user.onboardingComplete) return;
    const timer = window.setTimeout(() => {
      const { id, email, registeredAt, lastSignInAt, ...profile } = user;
      void api('/api/profile', { method: 'PUT', body: JSON.stringify({ profile: { ...profile, language } }) }, token)
        .catch((error: Error) => notify(localizeApiError(error.message, t)));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [user, token, language, notify]);

  const finishAuth = (nextToken: string, nextUser: UserProfile) => {
    localStorage.setItem('caloriest-session', nextToken);
    setToken(nextToken);
    setUser(withTodaysActivity(nextUser));
    setLanguage((nextUser.language as LanguageCode) || language);
    setPage(nextUser.onboardingComplete ? 'app' : 'onboarding');
  };

  const updateUser = (patch: Partial<UserProfile>) => {
    setUser((previous) => previous ? { ...previous, ...patch } : previous);
  };

  const updateDailyActivity = (patch: Partial<NonNullable<UserProfile['dailyLogs']>[string]>) => {
    setUser((previous) => {
      if (!previous) return previous;
      const date = getTodayKey();
      const today = previous.dailyLogs?.[date] || { water: previous.water || 0, steps: previous.steps || 0 };
      const activity = { ...today, ...patch };
      return {
        ...previous,
        ...activity,
        dailyLogs: { ...previous.dailyLogs, [date]: activity },
      };
    });
  };

  const signOut = async () => {
    try { if (token) await api('/api/logout', { method: 'POST' }, token); }
    catch (error) { notify(error instanceof Error ? localizeApiError(error.message, t) : t('connectionError')); }
    localStorage.removeItem('caloriest-session');
    setToken('');
    setUser(null);
    setPage('landing');
    setView('dashboard');
  };

  const acceptMeal = (meal: Omit<MealEntry, 'id' | 'date'>) => {
    if (!user) return;
    const entry: MealEntry = { ...meal, id: crypto.randomUUID(), date: `${getTodayKey()}T${new Date().toISOString().slice(11)}` };
    updateUser({ meals: [entry, ...user.meals] });
    setScannerOpen(false);
    setQuickAddOpen(false);
    notify(`${entry.name} · ${t('addEntry')}`);
  };

  const languageAndTheme = (
    <>
      <LanguageSelect value={language} onChange={setLanguage} label={t('language')} />
      <ThemeButton dark={dark} onClick={() => setDark(!dark)} label={dark ? t('light') : t('dark')} />
    </>
  );

  if (loading) {
    return <main className="loading-screen"><Brand /><div className="loading-orbit" /><span>{t('tagline')}</span></main>;
  }

  if (window.location.pathname === '/admin') {
    return <AdminPage language={language} dark={dark} onLanguage={setLanguage} onTheme={() => setDark(!dark)} t={t} />;
  }

  return (
    <div className={`app-shell ${page === 'landing' ? 'landing-shell' : ''}`} dir={language === 'ar' ? 'rtl' : 'ltr'}>
      {page === 'landing' && (
        <LandingPage
          t={t}
          language={language}
          setLanguage={setLanguage}
          dark={dark}
          toggleTheme={() => setDark(!dark)}
          apkUrl={apkUrl}
          onStart={() => { setAuthMode('register'); setPage('auth'); }}
          onSignIn={() => { setAuthMode('login'); setPage('auth'); }}
          languageAndTheme={languageAndTheme}
          notify={notify}
        />
      )}
      {page === 'auth' && (
        <AuthPage
          mode={authMode}
          onMode={setAuthMode}
          t={t}
          language={language}
          setLanguage={setLanguage}
          dark={dark}
          toggleTheme={() => setDark(!dark)}
          onSuccess={finishAuth}
          onBack={() => setPage('landing')}
          notify={notify}
        />
      )}
      {page === 'onboarding' && user && (
        <Onboarding
          user={user}
          t={t}
          onChange={updateUser}
          onFinish={() => {
            if (!user) return;
            const nutrition = getNutritionSummary(user);
            updateUser({ dailyTarget: nutrition.target, onboardingComplete: true, language });
            setPage('app');
          }}
          signOut={signOut}
          languageAndTheme={languageAndTheme}
        />
      )}
      {page === 'app' && user && (
        <DashboardApp
          user={user}
          view={view}
          setView={setView}
          t={t}
          language={language}
          onLanguage={setLanguage}
          dark={dark}
          toggleTheme={() => setDark(!dark)}
          updateUser={updateUser}
          updateDailyActivity={updateDailyActivity}
          signOut={signOut}
          onScan={() => setScannerOpen(true)}
          onQuickAdd={() => setQuickAddOpen(true)}
          notify={notify}
        />
      )}
      {scannerOpen && user && <ScannerModal user={user} language={language} t={t} onClose={() => setScannerOpen(false)} onAdd={acceptMeal} />}
      {quickAddOpen && user && <QuickAddModal user={user} language={language} t={t} onClose={() => setQuickAddOpen(false)} onAdd={acceptMeal} />}
      {toast && <div className="toast" role="status"><Check size={17} />{toast}</div>}
    </div>
  );
}

function LandingPage({
  t, language, setLanguage, dark, toggleTheme, apkUrl, onStart, onSignIn, languageAndTheme, notify,
}: {
  t: (key: Parameters<typeof translate>[1]) => string;
  language: LanguageCode;
  setLanguage: (language: LanguageCode) => void;
  dark: boolean;
  toggleTheme: () => void;
  apkUrl: string;
  onStart: () => void;
  onSignIn: () => void;
  languageAndTheme: React.ReactNode;
  notify: (message: string) => void;
}) {
  const apkAction = () => {
    if (apkUrl) window.open(apkUrl, '_blank', 'noopener,noreferrer');
    else notify(t('apkNotConfigured'));
  };
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  return (
    <main className="landing-page">
      <header className="landing-header">
        <Brand />
        <nav className="landing-actions" aria-label={t('language')}>
          {languageAndTheme}
          <button className="button button-outline top-start" onClick={onSignIn}>{t('signIn')} <ArrowUpRight size={16} /></button>
        </nav>
      </header>
      <section className="hero-section">
        <div className="hero-copy">
          <div className="eyebrow"><span className="pulse-dot" /> {t('tagline')}</div>
          <h1 key={language} className="hero-headline">{t('welcome')}</h1>
          <p className="hero-subtitle">{t('tagline')}</p>
          <div className="hero-cta-row">
            <button className="button button-primary button-large" onClick={() => setLanguagePickerOpen(true)}>{t('start')} <ArrowRight size={18} /></button>
            <button className="button button-apk button-large" onClick={apkAction}><span className="apk-icon">↓</span>{t('apk')}</button>
          </div>
          <div className="hero-proof"><div className="avatar-stack"><span>J</span><span>M</span><span>A</span><span>+</span></div><p><strong>{t('smallWins')}</strong><br />{t('tagline')}</p></div>
          <div className="hero-language">
            <Globe2 size={17} /><span>{t('language')}</span>
            <LanguageSelect value={language} onChange={setLanguage} label={t('language')} />
          </div>
        </div>
        <div className="hero-visual">
          <div className="orbital orbital-one" /><div className="orbital orbital-two" />
          <div className="floating-leaf leaf-one"><Leaf size={29} /></div>
          <div className="floating-leaf leaf-two"><Sparkles size={20} /></div>
          <div className="hero-phone">
            <div className="phone-speaker" />
            <div className="phone-greeting"><span>{formatGreetingDate(new Date(), language).toUpperCase()}</span><strong>{t('welcome')}</strong></div>
            <div className="phone-calorie-card">
              <div className="phone-card-top"><span>{t('target')}</span><Target size={17} /></div>
              <div className="phone-ring">
                <svg viewBox="0 0 124 124" aria-label={t('target')}>
                  <circle cx="62" cy="62" r="52" />
                  <circle className="ring-progress" cx="62" cy="62" r="52" />
                </svg>
                <div className="ring-copy"><b>1,284</b><span>/ 1,850 kcal</span></div>
              </div>
              <div className="phone-card-foot"><span><i className="green-dot" /> 566 {t('remaining')}</span><ArrowUpRight size={16} /></div>
            </div>
            <div className="phone-macro-row">
              <div><span className="macro-dot protein-dot" /><b>72g</b><small>{t('protein')}</small><span className="mini-track"><i style={{ width: '68%' }} /></span></div>
              <div><span className="macro-dot carb-dot" /><b>128g</b><small>{t('carbs')}</small><span className="mini-track"><i style={{ width: '56%' }} /></span></div>
              <div><span className="macro-dot fat-dot" /><b>42g</b><small>{t('fats')}</small><span className="mini-track"><i style={{ width: '61%' }} /></span></div>
            </div>
            <div className="phone-water"><span className="water-icon"><Droplets size={18} /></span><span><b>{t('water')}</b><small>5 / 8</small></span><Plus size={18} /></div>
          </div>
          <div className="float-card float-card-one"><span className="float-icon"><Sparkles size={16} /></span><span><b>{t('scanFood')}</b><small>{t('scanInSeconds')}</small></span></div>
          <div className="float-card float-card-two"><span className="float-check"><Check size={16} /></span><span><b>{t('smallWins')}</b><small>{t('rightPace')}</small></span></div>
          <div className="hero-glow" />
        </div>
      </section>
      <section className="landing-footer">
        <span><ShieldCheck size={15} /> {t('builtForWellbeing')}</span>
        <div><span>Mikhail Volikin</span><span>•</span><span>{t('goalsYourPace')}</span></div>
        <button className="footer-theme" onClick={toggleTheme}>{dark ? <Sun size={15} /> : <Moon size={15} />} {dark ? t('light') : t('dark')}</button>
      </section>
      {languagePickerOpen && (
        <Modal title={t('language')} onClose={() => setLanguagePickerOpen(false)} closeLabel={t('close')}>
          <div className="language-picker">
            <p>{t('chooseLanguage')}</p>
            <div className="language-picker-grid">
              {languages.map((item) => (
                <button
                  type="button"
                  className={language === item.code ? 'selected' : ''}
                  key={item.code}
                  onClick={() => {
                    setLanguage(item.code);
                    setLanguagePickerOpen(false);
                    onStart();
                  }}
                >
                  {item.name}
                  {language === item.code && <Check size={16} />}
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}

function AuthPage({
  mode, onMode, t, language, setLanguage, dark, toggleTheme, onSuccess, onBack, notify,
}: {
  mode: AuthMode;
  onMode: (mode: AuthMode) => void;
  t: (key: Parameters<typeof translate>[1]) => string;
  language: LanguageCode;
  setLanguage: (language: LanguageCode) => void;
  dark: boolean;
  toggleTheme: () => void;
  onSuccess: (token: string, user: UserProfile) => void;
  onBack: () => void;
  notify: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const isRegister = mode === 'register';

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') || '');
    if (isRegister && password !== passwordConfirm) {
      notify(t('passwordMismatch'));
      return;
    }
    setBusy(true);
    try {
      const endpoint = isRegister ? '/api/register' : '/api/login';
      const body = Object.fromEntries(form.entries());
      const result = await api<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ ...body, language }),
      });
      onSuccess(result.token, result.user);
    } catch (error) {
      notify(error instanceof Error ? localizeApiError(error.message, t) : t('connectionError'));
    } finally { setBusy(false); }
  };

  return (
    <main className="auth-page">
      <div className="auth-topbar"><button className="back-link" onClick={onBack}><ArrowLeft size={17} /> {t('back')}</button><div className="auth-controls"><LanguageSelect value={language} onChange={setLanguage} label={t('language')} /><ThemeButton dark={dark} onClick={toggleTheme} label={dark ? t('light') : t('dark')} /></div></div>
      <div className="auth-layout">
        <aside className="auth-aside">
          <Brand />
          <div className="auth-aside-copy"><div className="eyebrow"><span className="pulse-dot" /> {t('tagline')}</div><h1>{isRegister ? t('registerPrompt') : t('signInPrompt')}<span className="hero-period">.</span></h1><p>{t('tagline')}</p><div className="auth-quote"><span>“</span><p>{t('smallWins')} {t('rightPace')}</p></div></div>
          <div className="auth-aside-art"><div className="auth-art-circle"><Leaf size={72} strokeWidth={1} /></div><div className="auth-art-dot" /></div>
        </aside>
        <section className="auth-form-wrap">
          <div className="auth-form-head"><span className="eyebrow">{isRegister ? t('personalSpace') : t('journeyContinues')}</span><h2>{isRegister ? t('register') : t('signIn')}</h2><p>{isRegister ? t('registerPrompt') : t('signInPrompt')}</p></div>
          <form className="auth-form" onSubmit={submit}>
            {isRegister && <div className="form-grid-two">
              <Field label={t('firstName')} name="firstName" required autoComplete="given-name" />
              <Field label={t('lastName')} name="lastName" required autoComplete="family-name" />
            </div>}
            <Field label={t('email')} name="email" type="email" required autoComplete="email" />
            {isRegister && <div className="form-grid-two">
              <Field label={t('height')} name="height" type="number" placeholder="cm" min="90" max="250" required />
              <Field label={t('phone')} name="phone" type="tel" placeholder="+1 555 000 0000" autoComplete="tel" required />
            </div>}
            {isRegister && <Field label={t('country')} name="country" placeholder={t('country')} required autoComplete="country-name" />}
            <Field label={t('password')} name="password" type="password" minLength={8} required autoComplete={isRegister ? 'new-password' : 'current-password'} />
            {isRegister && <Field label={t('confirmPassword')} name="confirmPassword" type="password" minLength={8} required autoComplete="new-password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} />}
            <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <span className="button-spinner" /> : null}{isRegister ? t('register') : t('signIn')} <ArrowRight size={17} /></button>
          </form>
          <div className="auth-switch">{isRegister ? t('alreadyAccount') : t('newToApp')} <button onClick={() => onMode(isRegister ? 'login' : 'register')}>{isRegister ? t('signIn') : t('register')}</button></div>
          <div className="privacy-note"><ShieldCheck size={15} /> {t('privacySecure')}</div>
        </section>
      </div>
      <footer className="auth-footer"><span>© 2026 Caloriest AI</span><span>{t('medicalNotice')}</span></footer>
    </main>
  );
}

function Field({
  label, name, type = 'text', required = false, ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) {
  return <label className="field"><span>{label}{required && <i> *</i>}</span><input name={name} type={type} required={required} {...props} /></label>;
}

function Onboarding({
  user, t, onChange, onFinish, signOut, languageAndTheme,
}: {
  user: UserProfile;
  t: (key: Parameters<typeof translate>[1]) => string;
  onChange: (patch: Partial<UserProfile>) => void;
  onFinish: () => void;
  signOut: () => void;
  languageAndTheme: React.ReactNode;
}) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const steps = [t('age'), t('targetWeight'), t('goal'), t('duration'), t('activity')];
  const next = () => {
    setError('');
    const valuesValid = step === 0 ? user.age >= 14 && user.age <= 100 && user.currentWeight > 0
      : step === 1 ? user.height >= 90 && user.targetWeight > 0
        : step === 3 ? user.goalWeeks > 0 : true;
    if (!valuesValid) { setError(t('invalidDetails')); return; }
    if (step === steps.length - 1) onFinish();
    else setStep((current) => current + 1);
  };
  return (
    <main className="onboarding-page">
      <header className="onboarding-header"><Brand />{languageAndTheme}<button className="text-button onboarding-signout" onClick={signOut}><LogOut size={15} />{t('logout')}</button></header>
      <section className="onboarding-card">
        <div className="onboarding-progress"><span>{t('step')} {step + 1} {t('of')} {steps.length}</span><span>{Math.round(((step + 1) / steps.length) * 100)}%</span><div className="progress-track"><i style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div></div>
        <div className="onboarding-heading"><span className="section-icon"><Sparkles size={20} /></span><h1>{t('setup')}</h1><p>{t('tagline')}</p></div>
        <div className="onboarding-step" key={step}>
          {step === 0 && <div className="form-grid-two"><Field label={t('age')} name="age" type="number" min="14" max="100" value={user.age || ''} onChange={(e) => onChange({ age: Number(e.target.value) })} required /><Field label={t('weight')} name="currentWeight" type="number" min="25" max="350" step="0.1" placeholder="kg" value={user.currentWeight || ''} onChange={(e) => onChange({ currentWeight: Number(e.target.value) })} required /></div>}
          {step === 1 && <div className="form-grid-two"><Field label={t('height')} name="height" type="number" min="90" max="250" placeholder="cm" value={user.height || ''} onChange={(e) => onChange({ height: Number(e.target.value) })} required /><Field label={t('targetWeight')} name="targetWeight" type="number" min="25" max="350" step="0.1" placeholder="kg" value={user.targetWeight || ''} onChange={(e) => onChange({ targetWeight: Number(e.target.value) })} required /></div>}
          {step === 2 && <div className="choice-grid goal-choices">{(['lose', 'gain', 'maintain'] as const).map((goal) => <button key={goal} className={`choice-card ${user.goal === goal ? 'selected' : ''}`} onClick={() => onChange({ goal })}><span className="choice-icon">{goal === 'lose' ? <ArrowDown /> : goal === 'gain' ? <ArrowUpRight /> : <Target />}</span><b>{t(goal)}</b><small>{goal === 'lose' ? t('goalDeficit') : goal === 'gain' ? t('goalSurplus') : t('balancedHabits')}</small>{user.goal === goal && <Check className="choice-check" size={18} />}</button>)}</div>}
          {step === 3 && <div className="duration-input"><label className="field"><span>{t('duration')}</span><div className="number-with-unit"><input name="goalWeeks" type="number" min="2" max="104" value={user.goalWeeks || ''} onChange={(e) => onChange({ goalWeeks: Number(e.target.value) })} /><span>{t('weeks')}</span></div></label><div className="duration-presets">{[4, 8, 12, 16, 24].map((weeks) => <button className={user.goalWeeks === weeks ? 'active' : ''} key={weeks} onClick={() => onChange({ goalWeeks: weeks })}>{weeks} {t('weekShort')}</button>)}</div><p className="field-hint"><CircleHelp size={15} /> {t('projection')}</p></div>}
          {step === 4 && <div className="final-step-fields"><label className="field"><span>{t('mealsPerDay')}</span><select value={user.mealsPerDay} onChange={(e) => onChange({ mealsPerDay: Number(e.target.value) })}>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} {t('meals')}</option>)}</select></label><label className="field"><span>{t('activity')}</span><select value={user.activity} onChange={(e) => onChange({ activity: e.target.value as UserProfile['activity'] })}><option value="sedentary">{t('sedentary')}</option><option value="low">{t('low')}</option><option value="moderate">{t('moderate')}</option><option value="active">{t('active')}</option></select></label><label className="field"><span>{t('budget')}</span><select value={user.budget} onChange={(e) => onChange({ budget: e.target.value as UserProfile['budget'] })}><option value="economy">{t('economy')}</option><option value="balanced">{t('balancedBudget')}</option><option value="flexible">{t('flexible')}</option></select></label></div>}
        </div>
        {error && <p className="inline-error">{error}</p>}
        <div className="onboarding-actions"><button className="button button-quiet" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}><ArrowLeft size={16} /> {t('back')}</button><button className="button button-primary" onClick={next}>{step === steps.length - 1 ? t('finish') : t('next')} <ArrowRight size={16} /></button></div>
        <p className="onboarding-safe"><ShieldCheck size={15} /> {t('dailyEstimate')}</p>
      </section>
    </main>
  );
}

const navItems: { key: View; translation: Parameters<typeof translate>[1]; icon: typeof BarChart3 }[] = [
  { key: 'dashboard', translation: 'dashboard', icon: BarChart3 },
  { key: 'history', translation: 'history', icon: History },
  { key: 'plan', translation: 'weeklyPlan', icon: Utensils },
  { key: 'tools', translation: 'tools', icon: Activity },
  { key: 'profile', translation: 'profile', icon: UserRound },
];

function translateMealType(type: string, t: (key: Parameters<typeof translate>[1]) => string): string {
  const mealTypeKeys: Record<string, 'breakfast' | 'lunch' | 'dinner' | 'snacks'> = {
    breakfast: 'breakfast',
    lunch: 'lunch',
    dinner: 'dinner',
    snack: 'snacks',
    snacks: 'snacks',
  };
  const key = mealTypeKeys[type.toLowerCase()];
  return key ? t(key) : type;
}

function DashboardApp({
  user, view, setView, t, language, onLanguage, dark, toggleTheme, updateUser, updateDailyActivity, signOut,
  onScan, onQuickAdd, notify,
}: {
  user: UserProfile;
  view: View;
  setView: (view: View) => void;
  t: (key: Parameters<typeof translate>[1]) => string;
  language: LanguageCode;
  onLanguage: (language: LanguageCode) => void;
  dark: boolean;
  toggleTheme: () => void;
  updateUser: (patch: Partial<UserProfile>) => void;
  updateDailyActivity: (patch: Partial<NonNullable<UserProfile['dailyLogs']>[string]>) => void;
  signOut: () => void;
  onScan: () => void;
  onQuickAdd: () => void;
  notify: (message: string) => void;
}) {
  const [mobileMenu, setMobileMenu] = useState(false);
  const name = user.firstName || user.email.split('@')[0];
  return (
    <div className="dashboard-layout">
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand"><Brand /></div>
        <div className="workspace-label">{t('profile')}</div>
        <nav className="side-nav" aria-label={t('dashboard')}>
          {navItems.map(({ key, translation, icon: Icon }) => (
            <button key={key} className={`nav-item ${view === key ? 'active' : ''}`} onClick={() => { setView(key); setMobileMenu(false); }}>
              <Icon size={19} /><span>{t(translation)}</span>{key === 'plan' && <span className="nav-new">7</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-goal"><div className="sidebar-goal-icon"><Leaf size={17} /></div><div><b>{t('today')}</b><span>{t('tagline')}</span></div></div>
        <button className="nav-item sidebar-signout" onClick={signOut}><LogOut size={18} /><span>{t('logout')}</span></button>
        <div className="sidebar-user"><span className="user-avatar">{name.charAt(0).toUpperCase()}</span><div><b>{name}</b><span>{user.email}</span></div><button className="icon-button mini-icon" aria-label={t('profile')} onClick={() => setView('profile')}><Settings2 size={17} /></button></div>
      </aside>
      {mobileMenu && <button className="mobile-backdrop" onClick={() => setMobileMenu(false)} aria-label={t('closeMenu')} />}
      <main className="main-column">
        <header className="dashboard-topbar">
          <button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label={mobileMenu ? t('closeMenu') : t('openMenu')}><Menu size={20} /></button>
          <div className="breadcrumb"><span>CALORIEST AI</span><i>/</i><b>{t(navItems.find((item) => item.key === view)?.translation || 'dashboard')}</b></div>
          <div className="topbar-actions"><LanguageSelect value={language} onChange={onLanguage} label={t('language')} /><ThemeButton dark={dark} onClick={toggleTheme} label={dark ? t('light') : t('dark')} /><button className="topbar-avatar" onClick={() => setView('profile')} aria-label={t('profile')}>{name.charAt(0).toUpperCase()}</button></div>
        </header>
        <div className="page-content">
          {view === 'dashboard' && <DashboardHome user={user} t={t} onQuickAdd={onQuickAdd} onScan={onScan} updateDailyActivity={updateDailyActivity} />}
          {view === 'history' && <HistoryPage user={user} t={t} />}
          {view === 'plan' && <PlanPage user={user} language={language} t={t} updateUser={updateUser} />}
          {view === 'tools' && <ToolsPage user={user} t={t} updateDailyActivity={updateDailyActivity} notify={notify} />}
          {view === 'profile' && <ProfilePage user={user} t={t} updateUser={updateUser} signOut={signOut} />}
        </div>
      </main>
      <nav className="mobile-nav" aria-label={t('navigation')}>
        <button className={view === 'dashboard' ? 'active' : ''} onClick={() => setView('dashboard')}><BarChart3 /><span>{t('dashboard')}</span></button>
        <button className={view === 'history' ? 'active' : ''} onClick={() => setView('history')}><History /><span>{t('history')}</span></button>
        <button className="mobile-scan-button" onClick={onScan} aria-label={t('scanFood')}><ScanLine /><span>{t('scanFood')}</span></button>
        <button className={view === 'plan' ? 'active' : ''} onClick={() => setView('plan')}><Utensils /><span>{t('weeklyPlan')}</span></button>
        <button className={view === 'tools' ? 'active' : ''} onClick={() => setView('tools')}><Activity /><span>{t('tools')}</span></button>
        <button className={view === 'profile' ? 'active' : ''} onClick={() => setView('profile')}><UserRound /><span>{t('profile')}</span></button>
      </nav>
    </div>
  );
}

function DashboardHome({
  user, t, onQuickAdd, onScan, updateDailyActivity,
}: {
  user: UserProfile;
  t: (key: Parameters<typeof translate>[1]) => string;
  onQuickAdd: () => void;
  onScan: () => void;
  updateDailyActivity: (patch: Partial<NonNullable<UserProfile['dailyLogs']>[string]>) => void;
}) {
  const todayMeals = getTodayMeals(user);
  const totals = getDayTotals(todayMeals);
  const nutrition = getNutritionSummary(user);
  const target = user.dailyTarget || nutrition.target;
  const percentage = Math.min(100, Math.round((totals.calories / Math.max(target, 1)) * 100));
  const vitamins = [...new Set(todayMeals.flatMap((meal) => meal.vitamins || []))];
  const greeting = formatGreetingDate(new Date(), user.language || 'en');
  const groups: { key: string; label: string; meals: MealEntry[] }[] = ['breakfast', 'lunch', 'dinner', 'snacks'].map((key) => ({
    key,
    label: t(key as 'breakfast' | 'lunch' | 'dinner' | 'snacks'),
    meals: todayMeals.filter((meal) => meal.mealType === key),
  }));
  const otherMeals = todayMeals.filter((meal) => !['breakfast', 'lunch', 'dinner', 'snacks'].includes(meal.mealType));
  return (
    <div className="dashboard-home page-enter">
      <div className="page-heading-row"><div><span className="eyebrow muted-eyebrow">{greeting.toUpperCase()}</span><h1>{t('today')}, {user.firstName || t('friend')}<span className="heading-period">.</span></h1><p>{t('tagline')}</p></div><button className="button button-outline desktop-scan" onClick={onScan}><ScanLine size={17} /> {t('scanFood')}</button></div>
      <section className="dashboard-grid">
        <article className="card calorie-card">
          <div className="card-heading"><div><span className="eyebrow muted-eyebrow">{t('target')}</span><h2>{t('calories')} <span>kcal</span></h2></div><span className="soft-icon"><Flame size={19} /></span></div>
          <div className="calorie-ring-wrap">
            <svg className="calorie-ring" viewBox="0 0 220 220" role="img" aria-label={`${totals.calories} ${t('calorieProgress')} ${target}`}>
              <circle className="ring-track" cx="110" cy="110" r="92" />
              <circle className="ring-value" cx="110" cy="110" r="92" style={{ strokeDasharray: `${(percentage / 100) * 578} 578` }} />
            </svg>
            <div className="calorie-ring-copy"><span>{t('consumed')}</span><strong>{Math.round(totals.calories).toLocaleString(user.language || 'en')}</strong><small>/ {target.toLocaleString(user.language || 'en')} kcal</small></div>
          </div>
          <div className="calorie-stats"><div><span className="stat-dot consumed-dot" /><span><b>{Math.round(totals.calories).toLocaleString(user.language || 'en')}</b><small>{t('consumed')}</small></span></div><div><span className="stat-dot remaining-dot" /><span><b>{Math.max(0, target - Math.round(totals.calories)).toLocaleString(user.language || 'en')}</b><small>{t('remaining')}</small></span></div></div>
          <div className={`goal-status ${user.goal}`}><Target size={15} />{user.goal === 'lose' ? t('deficitStatus') : user.goal === 'gain' ? t('surplusStatus') : t('maintenanceStatus')}</div>
        </article>
        <article className="card macros-card">
          <div className="card-heading"><div><span className="eyebrow muted-eyebrow">{t('dailyBalance')}</span><h2>{t('macros')}</h2></div><span className="soft-icon"><BarChart3 size={19} /></span></div>
          <MacroBar label={t('protein')} value={Math.round(totals.protein)} goal={Math.round(target * 0.25 / 4)} unit="g" color="protein" />
          <MacroBar label={t('carbs')} value={Math.round(totals.carbs)} goal={Math.round(target * 0.45 / 4)} unit="g" color="carb" />
          <MacroBar label={t('fats')} value={Math.round(totals.fat)} goal={Math.round(target * 0.3 / 9)} unit="g" color="fat" />
          <div className="macro-note"><span className="macro-note-dot" /> {t('dailyEstimate')}</div>
        </article>
        <article className="card hydration-card">
          <div className="card-heading"><div><span className="eyebrow muted-eyebrow">{t('keepWaterClose')}</span><h2>{t('water')}</h2></div><span className="soft-icon water-soft"><Droplets size={19} /></span></div>
          <div className="hydration-count"><strong>{user.water || 0}</strong><span>/ 8</span><small>{Math.round((user.water || 0) * 250)} / 2,000 ml</small></div>
          <div className="water-glasses">{Array.from({ length: 8 }, (_, index) => <span className={index < (user.water || 0) ? 'filled' : ''} key={index}><Droplets size={15} /></span>)}</div>
          <div className="water-actions"><span>{t('sipsAddUp')}</span><button className="button button-small button-water" onClick={() => updateDailyActivity({ water: Math.min(20, (user.water || 0) + 1) })}><Plus size={15} /> {t('addWater')}</button></div>
        </article>
        <article className="card vitamins-card">
          <div className="card-heading"><div><span className="eyebrow muted-eyebrow">{t('fromTodayFood')}</span><h2>{t('micronutrients')}</h2></div><span className="soft-icon vitamin-soft"><Sparkles size={18} /></span></div>
          {vitamins.length ? <div className="vitamin-pills">{vitamins.map((vitamin) => <span key={vitamin}>{vitamin}</span>)}</div> : <div className="empty-vitamins"><span className="vitamin-placeholder"><Leaf size={20} /></span><p>{t('vitaminsEmpty')}</p></div>}
          <div className="vitamin-foot"><CircleHelp size={14} /> {t('estimateNote')}</div>
        </article>
      </section>
      <section className="dashboard-lower-grid">
        <div className="card meal-log-card">
          <div className="card-heading meal-log-heading"><div><span className="eyebrow muted-eyebrow">{t('nourishDay')}</span><h2>{t('todaysMeals')}</h2></div><button className="text-button" onClick={onQuickAdd}><Plus size={16} /> {t('logFood')}</button></div>
          {groups.map((group) => <div className="meal-category" key={group.key}>
            <div className="meal-category-heading"><h3>{group.label}</h3><span>{group.meals.length || '—'}</span><button onClick={onQuickAdd} aria-label={`${t('addSomething')}: ${group.label}`}><Plus size={16} /></button></div>
            {group.meals.length ? group.meals.map((meal) => <MealRow meal={meal} t={t} key={meal.id} />) : <button className="meal-empty-row" onClick={onQuickAdd}><span className="meal-empty-plus"><Plus size={15} /></span><span>{t('addSomething')}</span></button>}
          </div>)}
          {otherMeals.map((meal) => <div className="meal-category" key={meal.id}><div className="meal-category-heading"><h3>{meal.mealType}</h3></div><MealRow meal={meal} t={t} /></div>)}
          {!todayMeals.length && <div className="first-meal-hint"><Sparkles size={15} /> {t('firstMeal')}</div>}
        </div>
        <div className="dashboard-side-stack">
          <ProjectionCard user={user} t={t} />
          <div className="card scanner-promo-card"><div className="scanner-promo-illustration"><div><ScanLine size={24} /></div><span className="scanner-sparkle">✦</span></div><div><span className="eyebrow muted-eyebrow">{t('aiHelp')}</span><h3>{t('plateQuestion')}</h3><p>{t('nutritionTip')}</p><button className="text-button" onClick={onScan}>{t('scanFood')} <ArrowRight size={16} /></button></div></div>
          <div className="journey-quote">
            <div className="quote-mark" aria-hidden="true">“</div>
            <div className="quote-copy">
              <p>{t('quotePast')}</p>
              <p>{t('quoteFuture')}</p>
            </div>
            <div className="quote-author"><span /><b>Mikhail Volinkin</b></div>
          </div>
        </div>
      </section>
    </div>
  );
}

function MacroBar({ label, value, goal, unit, color }: { label: string; value: number; goal: number; unit: string; color: string }) {
  return <div className={`macro-row ${color}`}><div className="macro-label"><span><i className={`macro-dot ${color}-dot`} />{label}</span><b>{value}<small> / {goal}{unit}</small></b></div><div className="macro-track"><i style={{ width: `${Math.min(100, goal ? value / goal * 100 : 0)}%` }} /></div></div>;
}

function MealRow({ meal, t }: { meal: MealEntry; t: (key: Parameters<typeof translate>[1]) => string }) {
  return <div className="logged-meal-row"><span className="meal-food-icon"><Utensils size={16} /></span><div><b>{meal.name}</b><span>{meal.grams ? `${meal.grams} g · ` : ''}{meal.source === 'ai' ? t('aiEstimate') : t('loggedMeal')}</span></div><strong>{Math.round(meal.calories)} <small>kcal</small></strong></div>;
}

function ProjectionCard({ user, t }: { user: UserProfile; t: (key: Parameters<typeof translate>[1]) => string }) {
  const summary = getNutritionSummary(user);
  const start = user.currentWeight || 0;
  const target = user.targetWeight || start;
  const actual = summary.projectedWeight;
  const min = Math.max(0, Math.min(start, target, actual) - 4);
  const max = Math.max(start, target, actual) + 4;
  const y = (weight: number) => 112 - ((weight - min) / Math.max(1, max - min)) * 90;
  const endY = y(actual);
  const path = `M 8 ${y(start)} C 68 ${y(start)}, 108 ${(y(start) + endY) / 2}, 176 ${endY}`;
  return <div className="card projection-card"><div className="card-heading"><div><span className="eyebrow muted-eyebrow">{t('duration')}</span><h2>{t('projection')}</h2></div><span className="soft-icon"><Activity size={18} /></span></div><div className="projection-chart"><svg viewBox="0 0 190 130" preserveAspectRatio="none" role="img" aria-label={`${actual} kg · ${t('targetLabel')} ${target} kg`}><defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--green)" stopOpacity=".22" /><stop offset="100%" stopColor="var(--green)" stopOpacity="0" /></linearGradient></defs><path className="target-line" d={`M 0 ${y(target)} H 190`} /><path className="projection-area" d={`${path} L 176 122 L 8 122 Z`} /><path className="projection-path" d={path} /><circle className="projection-point" cx="176" cy={endY} r="4" /></svg><div className="chart-labels"><span>{t('now')}<br /><b>{start} kg</b></span><span>{user.goalWeeks || 12} {t('weekLabel')}<br /><b>{actual} kg</b></span></div></div><div className="projection-note"><span className="projection-legend"><i /> {t('projection')}</span><span className="target-legend"><i /> {t('targetLabel')} {target} kg</span></div></div>;
}

function HistoryPage({ user, t }: { user: UserProfile; t: (key: Parameters<typeof translate>[1]) => string }) {
  const [date, setDate] = useState(getTodayKey());
  const meals = [...(user.meals || [])].filter((meal) => meal.date.slice(0, 10) === date).sort((a, b) => b.date.localeCompare(a.date));
  const totals = getDayTotals(meals);
  const grouped = meals.reduce<Record<string, MealEntry[]>>((groups, meal) => {
    (groups[meal.mealType] ||= []).push(meal);
    return groups;
  }, {});
  return <div className="page-enter secondary-page"><PageHeading eyebrow={t('historyStory')} title={t('history')} description={t('historyDescription')} /><div className="history-toolbar card"><label className="date-picker"><Clock3 size={17} /><span>{t('today')}</span><input type="date" value={date} max={getTodayKey()} onChange={(e) => setDate(e.target.value)} /></label><div className="history-total"><span>{meals.length} {t('mealCount')}</span><b>{Math.round(totals.calories).toLocaleString(user.language || 'en')} kcal</b></div></div>
    {meals.length ? <div className="history-list">{Object.entries(grouped).map(([category, entries]) => <section className="card history-group" key={category}><div className="history-group-title"><h2>{translateMealType(category, t)}</h2><span>{Math.round(entries.reduce((sum, meal) => sum + meal.calories, 0))} kcal</span></div>{entries.map((meal) => <div className="history-entry" key={meal.id}><span className="meal-food-icon"><Utensils size={16} /></span><div><b>{meal.name}</b><small>{new Date(meal.date).toLocaleTimeString(user.language || 'en', { hour: 'numeric', minute: '2-digit' })} · P {meal.protein}g · C {meal.carbs}g · F {meal.fat}g</small></div><strong>{Math.round(meal.calories)} <small>kcal</small></strong></div>)}</section>)}</div> : <div className="empty-state card"><span className="empty-state-icon"><History size={24} /></span><h2>{t('freshPage')}</h2><p>{t('noMeals')} {t('startJournal')}</p></div>}
  </div>;
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return <div className="page-heading-row secondary-heading"><div><span className="eyebrow muted-eyebrow">{eyebrow}</span><h1>{title}<span className="heading-period">.</span></h1><p>{description}</p></div>{action}</div>;
}

function PlanPage({ user, language, t, updateUser }: { user: UserProfile; language: LanguageCode; t: (key: Parameters<typeof translate>[1]) => string; updateUser: (patch: Partial<UserProfile>) => void }) {
  const plan = useMemo(() => createWeeklyPlan(user), [user.budget, user.mealsPerDay, user.dailyTarget, user.goal, user.goalWeeks, user.currentWeight, user.height, user.activity]);
  const goalNote = user.goal === 'lose' ? t('goalDeficit') : user.goal === 'gain' ? t('goalSurplus') : t('balancedHabits');
  return <div className="page-enter secondary-page"><PageHeading eyebrow={t('planInspiration')} title={t('weeklyPlan')} description={t('planDescription')} action={<button className="button button-outline" onClick={() => window.print()}><ArrowDown size={16} /> {t('printPlan')}</button>} />
    <section className={`plan-goal-banner ${user.goal}`}>
      <span className="plan-goal-icon"><Target size={20} /></span>
      <div><span className="eyebrow muted-eyebrow">{t('goal')}</span><h3>{t(user.goal)} · {goalNote}</h3><p>{t('dailyEstimate')}</p></div>
      <b>{(user.dailyTarget || getNutritionSummary(user).target).toLocaleString(user.language || 'en')} <small>kcal</small></b>
    </section>
    <section className="plan-controls card"><div><span className="eyebrow muted-eyebrow">{t('budget')}</span><h3>{t('goodFoodRange')}</h3><p>{t('estimatedPerDay')} {t('priceNote')}</p></div><div className="plan-control-fields"><label className="field"><span>{t('budget')}</span><select value={user.budget} onChange={(e) => updateUser({ budget: e.target.value as UserProfile['budget'] })}><option value="economy">{t('economy')}</option><option value="balanced">{t('balancedBudget')}</option><option value="flexible">{t('flexible')}</option></select></label><label className="field"><span>{t('currency')}</span><select value={user.currency || 'USD'} onChange={(e) => updateUser({ currency: e.target.value })}>{['USD', 'EUR', 'GBP', 'UZS', 'INR', 'TRY', 'KRW', 'JPY', 'BRL', 'RUB'].map((code) => <option key={code}>{code}</option>)}</select></label></div><div className="plan-target"><span><Flame size={15} /> {t('dailyCalorieTarget')}</span><b>{(user.dailyTarget || getNutritionSummary(user).target).toLocaleString(user.language || 'en')} <small>kcal</small></b></div></section>
    <div className="week-grid">{plan.map((day) => { const dayNumber = day.day.split(' ')[1]; return <article className="card day-card" key={day.day}><div className="day-card-heading"><span className="day-number">{dayNumber}</span><div><span className="eyebrow muted-eyebrow">{t('day')} {dayNumber}</span><h2>{day.meals.length} {t('nourishingMeals')}</h2></div></div><div className="day-meals">{day.meals.map((meal, index) => <div className="day-meal" key={`${day.day}-${meal.type}`}><span className={`day-meal-icon day-icon-${index % 3}`}><Utensils size={15} /></span><div><small>{translateMealType(meal.type, t)}</small><b>{translatePlanFood(meal.name, language)}</b></div><span className="day-meal-kcal">{meal.calories} kcal</span></div>)}</div><div className="day-card-foot"><span>{t('approxDailyCost')}</span><b>{new Intl.NumberFormat(user.language || 'en', { style: 'currency', currency: day.currency, maximumFractionDigits: 0 }).format(day.estimatedCost)}</b></div></article>; })}</div>
    <div className="plan-disclaimer"><CircleHelp size={16} /><p>{t('planDisclaimer')}</p></div>
  </div>;
}

function ToolsPage({ user, t, updateDailyActivity, notify }: { user: UserProfile; t: (key: Parameters<typeof translate>[1]) => string; updateDailyActivity: (patch: Partial<NonNullable<UserProfile['dailyLogs']>[string]>) => void; notify: (message: string) => void }) {
  const [bmiWeight, setBmiWeight] = useState(String(user.currentWeight || ''));
  const [bmiHeight, setBmiHeight] = useState(String(user.height || ''));
  const [bmiResult, setBmiResult] = useState<ReturnType<typeof calculateBMI> | null>(null);
  const [motionOn, setMotionOn] = useState(false);
  const lastStepAt = useRef(0);
  const stepCount = user.steps || 0;
  useEffect(() => {
    if (!motionOn) return;
    const handleMotion = (event: DeviceMotionEvent) => {
      const acceleration = event.accelerationIncludingGravity;
      if (!acceleration) return;
      const magnitude = Math.sqrt((acceleration.x || 0) ** 2 + (acceleration.y || 0) ** 2 + (acceleration.z || 0) ** 2);
      const now = Date.now();
      if (magnitude > 17 && now - lastStepAt.current > 340) {
        lastStepAt.current = now;
        updateDailyActivity({ steps: Math.min(200000, (user.steps || 0) + 1) });
      }
    };
    window.addEventListener('devicemotion', handleMotion);
    return () => window.removeEventListener('devicemotion', handleMotion);
  }, [motionOn, updateDailyActivity, user.steps]);
  const startMotion = async () => {
    const motionEvent = DeviceMotionEvent as typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> };
    if (typeof DeviceMotionEvent === 'undefined') { notify(t('motionUnsupported')); return; }
    if (motionEvent.requestPermission) {
      try {
        const permission = await motionEvent.requestPermission();
        if (permission !== 'granted') { notify(t('motionDenied')); return; }
      } catch { notify(t('motionAccessError')); return; }
    }
    setMotionOn(true);
    notify(t('countingOn'));
  };
  const calculate = (event: React.FormEvent) => {
    event.preventDefault();
    const weight = Number(bmiWeight);
    const height = Number(bmiHeight);
    if (weight <= 0 || height <= 0) { notify(t('validMeasurements')); return; }
    setBmiResult(calculateBMI(weight, height));
  };
  return <div className="page-enter secondary-page"><PageHeading eyebrow={t('toolsEyebrow')} title={t('tools')} description={t('toolsDescription')} />
    <div className="tools-grid">
      <section className="card bmi-card"><div className="tool-card-title"><span className="tool-title-icon bmi-title-icon"><Activity size={20} /></span><div><span className="eyebrow muted-eyebrow">{t('simpleCheck')}</span><h2>{t('bmi')}</h2></div></div><p className="tool-description">{t('bmiDescription')}</p><form className="bmi-form" onSubmit={calculate}><Field label={t('weight')} name="bmiWeight" type="number" step="0.1" value={bmiWeight} onChange={(e) => setBmiWeight(e.target.value)} required /><Field label={t('height')} name="bmiHeight" type="number" value={bmiHeight} onChange={(e) => setBmiHeight(e.target.value)} required /><button className="button button-primary" type="submit">{t('calculate')} <ArrowRight size={16} /></button></form>{bmiResult && <div className="bmi-result"><div className="bmi-result-value"><strong>{bmiResult.value}</strong><span>{t(bmiResult.category === 'Underweight' ? 'bmiUnderweight' : bmiResult.category === 'Healthy range' ? 'bmiHealthy' : bmiResult.category === 'Overweight' ? 'bmiOverweight' : 'bmiObesity')}</span></div><p>{t('healthyRange')} <b>{bmiResult.healthyLow}–{bmiResult.healthyHigh} kg</b>.</p></div>}<div className="tool-caveat"><CircleHelp size={15} /> {t('bmiCaveat')}</div></section>
      <section className="card steps-card"><div className="tool-card-title"><span className="tool-title-icon steps-title-icon"><Footprints size={20} /></span><div><span className="eyebrow muted-eyebrow">{t('movementYourWay')}</span><h2>{t('steps')}</h2></div><span className={`sensor-status ${motionOn ? 'sensor-on' : ''}`}><i />{motionOn ? t('sensing') : t('ready')}</span></div><p className="tool-description">{t('movementDescription')}</p><div className="step-count-display"><div className="step-count-ring"><Footprints size={28} /><strong>{stepCount.toLocaleString(user.language || 'en')}</strong><span>{t('stepsToday')}</span></div><div className="step-stats"><div><span>{t('estimatedDistance')}</span><b>{(stepCount * 0.00075).toFixed(2)} km</b></div><div><span>{t('activeEnergy')}</span><b>~{Math.round(stepCount * 0.04)} kcal</b></div></div></div><div className="step-goal"><div><span>{t('movementGoal')}</span><b>{Math.min(100, Math.round(stepCount / 8000 * 100))}%</b></div><div className="macro-track"><i style={{ width: `${Math.min(100, stepCount / 8000 * 100)}%` }} /></div></div><label className="field manual-steps"><span>{t('manualSteps')}</span><div className="manual-step-input"><input type="number" min="0" max="200000" placeholder="0" onChange={(e) => updateDailyActivity({ steps: Math.min(200000, Number(e.target.value) || 0) })} value={stepCount || ''} /><span>{t('stepsUnit')}</span></div></label><button className={`button ${motionOn ? 'button-outline' : 'button-primary'} full-button`} onClick={motionOn ? () => setMotionOn(false) : startMotion}>{motionOn ? t('pauseSensor') : t('enableMotion')} <Footprints size={17} /></button><div className="tool-caveat"><CircleHelp size={15} /> {t('stepCaveat')}</div></section>
    </div>
  </div>;
}

function ProfilePage({ user, t, updateUser, signOut }: { user: UserProfile; t: (key: Parameters<typeof translate>[1]) => string; updateUser: (patch: Partial<UserProfile>) => void; signOut: () => void }) {
  const [saved, setSaved] = useState(false);
  const [edited, setEdited] = useState<Partial<UserProfile>>({});
  const values = { ...user, ...edited };
  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    updateUser({ ...edited, dailyTarget: getNutritionSummary({ ...user, ...edited }).target });
    setEdited({});
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2400);
  };
  return <div className="page-enter secondary-page"><PageHeading eyebrow={t('profileEyebrow')} title={t('profile')} description={t('profileDescription')} />
    <div className="profile-layout"><form className="card profile-form" onSubmit={handleSave}><div className="profile-card-heading"><span className="profile-avatar-large">{user.firstName.charAt(0).toUpperCase() || 'U'}</span><div><h2>{user.firstName} {user.lastName}</h2><p>{user.email}</p></div><span className="profile-shield"><ShieldCheck size={18} /> {t('private')}</span></div><h3>{t('personalInformation')}</h3><div className="form-grid-two"><Field label={t('firstName')} name="firstName" value={values.firstName} onChange={(e) => setEdited({ ...edited, firstName: e.target.value })} /><Field label={t('lastName')} name="lastName" value={values.lastName} onChange={(e) => setEdited({ ...edited, lastName: e.target.value })} /><Field label={t('phone')} name="phone" type="tel" value={values.phone} onChange={(e) => setEdited({ ...edited, phone: e.target.value })} /><Field label={t('country')} name="country" value={values.country} onChange={(e) => setEdited({ ...edited, country: e.target.value })} /></div><h3>{t('nutritionPlan')}</h3><div className="form-grid-two"><Field label={t('age')} name="age" type="number" value={values.age || ''} onChange={(e) => setEdited({ ...edited, age: Number(e.target.value) })} /><Field label={t('height')} name="height" type="number" value={values.height || ''} onChange={(e) => setEdited({ ...edited, height: Number(e.target.value) })} /><Field label={t('weight')} name="currentWeight" type="number" step="0.1" value={values.currentWeight || ''} onChange={(e) => setEdited({ ...edited, currentWeight: Number(e.target.value) })} /><Field label={t('targetWeight')} name="targetWeight" type="number" step="0.1" value={values.targetWeight || ''} onChange={(e) => setEdited({ ...edited, targetWeight: Number(e.target.value) })} /><label className="field"><span>{t('goal')}</span><select value={values.goal} onChange={(e) => setEdited({ ...edited, goal: e.target.value as UserProfile['goal'] })}><option value="lose">{t('lose')}</option><option value="gain">{t('gain')}</option><option value="maintain">{t('maintain')}</option></select></label><Field label={t('duration')} name="goalWeeks" type="number" min="2" max="104" value={values.goalWeeks || ''} onChange={(e) => setEdited({ ...edited, goalWeeks: Number(e.target.value) })} /><label className="field"><span>{t('mealsPerDay')}</span><select value={values.mealsPerDay} onChange={(e) => setEdited({ ...edited, mealsPerDay: Number(e.target.value) })}>{[2, 3, 4, 5].map((n) => <option value={n} key={n}>{n} {t('meals')}</option>)}</select></label><label className="field"><span>{t('activity')}</span><select value={values.activity} onChange={(e) => setEdited({ ...edited, activity: e.target.value as UserProfile['activity'] })}><option value="sedentary">{t('sedentary')}</option><option value="low">{t('low')}</option><option value="moderate">{t('moderate')}</option><option value="active">{t('active')}</option></select></label><label className="field"><span>{t('budget')}</span><select value={values.budget} onChange={(e) => setEdited({ ...edited, budget: e.target.value as UserProfile['budget'] })}><option value="economy">{t('economy')}</option><option value="balanced">{t('balancedBudget')}</option><option value="flexible">{t('flexible')}</option></select></label></div><div className="profile-form-actions"><button className="button button-primary" type="submit">{saved ? <Check size={16} /> : null}{saved ? t('saved') : t('save')}</button></div></form><aside className="profile-side"><div className="card profile-goal-card"><span className="soft-icon"><Target size={18} /></span><span className="eyebrow muted-eyebrow">{t('goal')}</span><h2>{t(user.goal)}</h2><p>{t('energyTargetDescription')}</p><div><b>{user.dailyTarget || getNutritionSummary(user).target}</b> {t('kcalPerDay')}</div><small>{t('bmr')} {getNutritionSummary(user).bmr} · {t('tdee')} {getNutritionSummary(user).tdee}</small></div><div className="card signout-card"><span><LogOut size={18} /></span><div><h3>{t('readyForBreak')}</h3><p>{t('progressWillStay')}</p><button className="button button-outline" onClick={signOut}>{t('logout')}</button></div></div></aside></div>
  </div>;
}

function QuickAddModal({
  user, language, t, onClose, onAdd,
}: {
  user: UserProfile;
  language: LanguageCode;
  t: (key: Parameters<typeof translate>[1]) => string;
  onClose: () => void;
  onAdd: (meal: Omit<MealEntry, 'id' | 'date'>) => void;
}) {
  const [type, setType] = useState<MealType>('breakfast');
  const [customType, setCustomType] = useState('');
  const [foodName, setFoodName] = useState('');
  const [grams, setGrams] = useState('');
  const [calories, setCalories] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [estimateBusy, setEstimateBusy] = useState(false);
  const [estimateError, setEstimateError] = useState('');

  const estimateWithAi = async () => {
    if (!foodName.trim() || !Number.isInteger(Number(grams)) || Number(grams) < 1) {
      setEstimateError(t('enterFoodAndGrams'));
      return;
    }
    setEstimateBusy(true);
    setEstimateError('');
    try {
      const result = await api<{ analysis: FoodAnalysis }>('/api/analyze-text', {
        method: 'POST',
        body: JSON.stringify({
          name: foodName.trim(),
          grams: Number(grams),
          language,
          goal: user.goal,
          dailyTarget: user.dailyTarget,
        }),
      }, localStorage.getItem('caloriest-session') || undefined);
      setFoodName(result.analysis.name);
      setCalories(String(Math.round(result.analysis.calories)));
      setProtein(String(Math.round(result.analysis.protein)));
      setCarbs(String(Math.round(result.analysis.carbs)));
      setFat(String(Math.round(result.analysis.fat)));
    } catch (reason) {
      setEstimateError(reason instanceof Error ? localizeApiError(reason.message, t) : t('genericAnalysisError'));
    } finally {
      setEstimateBusy(false);
    }
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onAdd({
      name: String(form.get('food') || '').trim(),
      mealType: type === 'custom' ? customType.trim() : type,
      calories: Number(form.get('calories')) || 0,
      protein: Number(form.get('protein')) || 0,
      fat: Number(form.get('fat')) || 0,
      carbs: Number(form.get('carbs')) || 0,
      grams: Number(form.get('grams')) || undefined,
      vitamins: String(form.get('vitamins') || '').split(',').map((vitamin) => vitamin.trim()).filter(Boolean).slice(0, 8),
      source: 'manual',
    });
  };
  return <Modal title={t('manual')} onClose={onClose} closeLabel={t('close')}><form className="modal-form" onSubmit={submit}><p className="modal-description">{t('mealDescription')}</p><Field label={t('foodName')} name="food" placeholder={t('exampleFood')} value={foodName} onChange={(event) => setFoodName(event.target.value)} required autoFocus /><label className="field"><span>{t('meal')}</span><select value={type} onChange={(e) => setType(e.target.value as MealType)}><option value="breakfast">{t('breakfast')}</option><option value="lunch">{t('lunch')}</option><option value="dinner">{t('dinner')}</option><option value="snacks">{t('snacks')}</option><option value="custom">{t('customSlot')}</option></select></label>{type === 'custom' && <Field label={t('customSlot')} name="customMeal" value={customType} onChange={(e) => setCustomType(e.target.value)} placeholder={t('exampleSlot')} required />}<div className="form-grid-two"><Field label={t('grams')} name="grams" type="number" min="1" max="3000" value={grams} onChange={(event) => setGrams(event.target.value)} required /><button className="button button-outline ai-estimate-button" type="button" onClick={() => void estimateWithAi()} disabled={estimateBusy}>{estimateBusy ? <span className="button-spinner" /> : <Sparkles size={16} />}{estimateBusy ? t('estimating') : t('estimateWithAi')}</button></div>{estimateError && <p className="inline-error">{estimateError}</p>}<div className="form-grid-two"><Field label={t('caloriesKcal')} name="calories" type="number" min="0" max="10000" value={calories} onChange={(event) => setCalories(event.target.value)} required /><Field label={t('vitaminsOptional')} name="vitamins" placeholder={t('exampleVitamins')} /></div><div className="form-grid-three"><Field label={`${t('protein')} (g)`} name="protein" type="number" min="0" max="1000" value={protein} onChange={(event) => setProtein(event.target.value)} /><Field label={`${t('carbs')} (g)`} name="carbs" type="number" min="0" max="1000" value={carbs} onChange={(event) => setCarbs(event.target.value)} /><Field label={`${t('fats')} (g)`} name="fat" type="number" min="0" max="1000" value={fat} onChange={(event) => setFat(event.target.value)} /></div><div className="modal-actions"><button className="button button-quiet" type="button" onClick={onClose}>{t('close')}</button><button className="button button-primary" type="submit">{t('addEntry')} <ArrowRight size={16} /></button></div></form></Modal>;
}

function ScannerModal({
  user, language, t, onClose, onAdd,
}: {
  user: UserProfile;
  language: LanguageCode;
  t: (key: Parameters<typeof translate>[1]) => string;
  onClose: () => void;
  onAdd: (meal: Omit<MealEntry, 'id' | 'date'>) => void;
}) {
  const [image, setImage] = useState<{ data: string; mimeType: string; name: string } | null>(null);
  const [grams, setGrams] = useState('');
  const [mealType, setMealType] = useState<MealType>('lunch');
  const [analysis, setAnalysis] = useState<FoodAnalysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<'cameraPermissionDenied' | 'cameraUnavailable' | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mountedRef = useRef(true);
  const cachedAnalysisRef = useRef<{
    imageData: string;
    grams: number;
    language: LanguageCode;
    goal: UserProfile['goal'];
    dailyTarget: number;
    analysis: FoodAnalysis;
  } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!cameraStream) return;
    const video = videoRef.current;
    if (video) {
      video.srcObject = cameraStream;
      void video.play().catch(() => {
        if (!mountedRef.current) return;
        setCameraError('cameraUnavailable');
        setCameraStream(null);
      });
    }
    return () => {
      cameraStream.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
    };
  }, [cameraStream]);

  const loadImage = (file: File) => {
    setError('');
    setCameraError(null);
    setAnalysis(null);
    setImage(null);
    if (file.size > 9 * 1024 * 1024) { setError(t('photoTooLarge')); return; }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/heic'].includes(file.type)) { setError(t('invalidPhotoType')); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImage({ data: reader.result, mimeType: file.type, name: file.name });
    };
    reader.onerror = () => setError(t('readImageError'));
    reader.readAsDataURL(file);
  };

  const chooseImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    setCameraStream(null);
    setCameraError(null);
    if (file) loadImage(file);
  };

  const startCamera = async () => {
    setError('');
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('cameraUnavailable');
      return;
    }
    setCameraBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      setCameraStream(stream);
    } catch (reason) {
      if (mountedRef.current) {
        setCameraError(reason instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(reason.name)
          ? 'cameraPermissionDenied'
          : 'cameraUnavailable');
      }
    } finally {
      if (mountedRef.current) setCameraBusy(false);
    }
  };

  const capturePhoto = async () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setCameraError('cameraUnavailable');
      return;
    }
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      setError(t('cameraCaptureFailed'));
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    let blob: Blob | null;
    try {
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    } catch {
      setError(t('cameraCaptureFailed'));
      return;
    }
    if (!blob) {
      setError(t('cameraCaptureFailed'));
      return;
    }
    setCameraStream(null);
    loadImage(new File([blob], 'camera-capture.jpg', { type: 'image/jpeg' }));
  };

  const analyze = async () => {
    if (!image) { setError(t('addPhotoFirst')); return; }
    const portionGrams = Number(grams);
    if (!Number.isInteger(portionGrams) || portionGrams < 1 || portionGrams > 3000) {
      setError(t('invalidWeight'));
      return;
    }
    const cached = cachedAnalysisRef.current;
    if (cached
      && cached.imageData === image.data
      && cached.grams === portionGrams
      && cached.language === language
      && cached.goal === user.goal
      && cached.dailyTarget === user.dailyTarget) {
      setAnalysis(cached.analysis);
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    setCameraError(null);
    try {
      const result = await api<{ analysis: FoodAnalysis }>('/api/analyze', {
        method: 'POST',
        body: JSON.stringify({ image: { data: image.data, mimeType: image.mimeType }, grams: portionGrams, language }),
      }, localStorage.getItem('caloriest-session') || undefined);
      setAnalysis(result.analysis);
      cachedAnalysisRef.current = {
        imageData: image.data,
        grams: portionGrams,
        language,
        goal: user.goal,
        dailyTarget: user.dailyTarget,
        analysis: result.analysis,
      };
    } catch (reason) {
      setError(reason instanceof Error ? localizeApiError(reason.message, t) : t('genericAnalysisError'));
    } finally { setBusy(false); }
  };
  const validGrams = Number.isInteger(Number(grams)) && Number(grams) >= 1 && Number(grams) <= 3000;
  const addAnalyzedFood = () => {
    if (!analysis) return;
    onAdd({
      name: analysis.name,
      mealType,
      calories: analysis.calories,
      protein: analysis.protein,
      fat: analysis.fat,
      carbs: analysis.carbs,
      grams: Number(grams),
      vitamins: analysis.vitamins,
      source: 'ai',
    });
  };
  return <Modal title={t('scanTitle')} onClose={onClose} closeLabel={t('close')} wide><div className="scanner-modal-content">
    <div className="scanner-upload-column"><p className="modal-description">{t('scannerDescription')}</p><div className={`upload-dropzone ${image ? 'has-image' : ''} ${cameraStream ? 'has-camera' : ''}`}>
      {cameraStream && !image
        ? <div className="camera-preview"><video ref={videoRef} autoPlay playsInline muted /><div className="camera-preview-actions"><button className="button button-quiet" onClick={() => setCameraStream(null)}>{t('close')}</button><button className="button button-primary" onClick={() => void capturePhoto()}><Camera size={16} /> {t('capturePhoto')}</button></div></div>
        : image
          ? <><img src={image.data} alt={t('selectedFood')} className="food-preview" /><div className="preview-overlay"><span><Check size={15} /> {image.name}</span><button className="preview-remove" onClick={() => { setImage(null); setAnalysis(null); }} aria-label={t('removePhoto')}><X size={15} /></button></div></>
          : <div className="upload-prompt"><span className="upload-icon"><ScanLine size={24} /></span><b>{t('whatEating')}</b><small>{t('photoTips')}</small></div>}
      <input ref={fileRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/heic" onChange={chooseImage} />
    </div><div className="upload-actions"><button className="button button-outline" onClick={() => { setCameraStream(null); setCameraError(null); fileRef.current?.click(); }} disabled={cameraBusy || busy}><Upload size={16} /> {t('upload')}</button><button className="button button-outline" onClick={() => void startCamera()} disabled={cameraBusy || busy || Boolean(cameraStream)}>{cameraBusy ? <span className="button-spinner" /> : <Camera size={16} />} {t('camera')}</button></div>
      <label className="field scanner-grams"><span>{t('grams')}</span><div className="number-with-unit"><input type="number" min="1" max="3000" step="1" placeholder="250" value={grams} onChange={(e) => { setGrams(e.target.value); setAnalysis(null); }} /><span>g</span></div><small className="scanner-grams-note">{t('gramsAccuracyNote')}</small></label>
      <label className="field"><span>{t('meal')}</span><select value={mealType} onChange={(e) => setMealType(e.target.value as MealType)}><option value="breakfast">{t('breakfast')}</option><option value="lunch">{t('lunch')}</option><option value="dinner">{t('dinner')}</option><option value="snacks">{t('snacks')}</option></select></label>
      <button className="button button-primary scanner-analyze" onClick={analyze} disabled={busy || cameraBusy || !image || !validGrams}>{busy ? <span className="button-spinner" /> : <Sparkles size={17} />}{busy ? t('analyzingMeal') : t('analyze')} <ArrowRight size={16} /></button>
      {(error || cameraError) && <p className="inline-error scanner-error">{cameraError ? t(cameraError) : error}</p>}
    </div>
    <div className="scanner-result-column">{analysis ? <AnalysisResult analysis={analysis} user={user} t={t} onAdd={addAnalyzedFood} /> : <div className="analysis-placeholder"><div className="analysis-orbit"><div><Sparkles size={25} /></div><span /><span /></div><h3>{t('analysisPlaceholderTitle')}</h3><p>{t('analysisPlaceholderText')}</p><div className="analysis-safety"><ShieldCheck size={15} /> {t('estimateDisclaimer')}</div></div>}</div>
  </div></Modal>;
}

function AnalysisResult({ analysis, user, t, onAdd }: { analysis: FoodAnalysis; user: UserProfile; t: (key: Parameters<typeof translate>[1]) => string; onAdd: () => void }) {
  const label = analysis.rating === 'beneficial' ? t('healthy') : analysis.rating === 'limit' ? t('limit') : t('balanced');
  return <div className="analysis-result"><div className={`analysis-rating ${analysis.rating}`}><span><Sparkles size={14} />{label}</span><small>{t('aiEstimateLabel')}</small></div><h3>{analysis.name}</h3><p className="analysis-portion">{t('estimatedFor')} {analysis.name.toLowerCase()}</p><div className="analysis-calories"><strong>{Math.round(analysis.calories)}</strong><span>kcal</span><small>{user.dailyTarget ? `${Math.round(analysis.calories / user.dailyTarget * 100)}% ${t('dailyTargetPercent')}` : t('estimatedEnergy')}</small></div><div className="analysis-macros"><div><b>{Math.round(analysis.protein)}g</b><span>{t('protein')}</span></div><div><b>{Math.round(analysis.carbs)}g</b><span>{t('carbs')}</span></div><div><b>{Math.round(analysis.fat)}g</b><span>{t('fats')}</span></div></div>{analysis.vitamins.length > 0 && <div className="analysis-vitamins"><span>{t('keyMicronutrients')}</span><div>{analysis.vitamins.map((vitamin) => <i key={vitamin}>{vitamin}</i>)}</div></div>}<div className="analysis-notes"><p><b><Check size={14} /> {t('theGood')}</b>{analysis.pros || t('nutritionTip')}</p>{analysis.cons && <p><b><CircleHelp size={14} /> {t('aNote')}</b>{analysis.cons}</p>}</div><div className="ai-recommendation"><Sparkles size={15} /><p><b>{t('goalThought')}</b>{analysis.recommendation}</p></div><button className="button button-primary full-button" onClick={onAdd}>{t('addEntry')} <Plus size={16} /></button><small className="estimate-disclaimer">{t('estimateDisclaimer')}</small></div>;
}

function Modal({ title, children, onClose, closeLabel, wide = false }: { title: string; children: React.ReactNode; onClose: () => void; closeLabel: string; wide?: boolean }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className={`modal-panel ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><header className="modal-header"><div><span className="eyebrow muted-eyebrow">CALORIEST AI</span><h2>{title}</h2></div><button className="icon-button" onClick={onClose} aria-label={closeLabel}><X size={20} /></button></header>{children}</section></div>;
}

interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  country: string;
  goal: string;
  registeredAt: string;
  lastSignInAt: string;
  signInStatus: string;
  activitySummary: string;
}

function AdminPage({
  language, dark, onLanguage, onTheme, t,
}: {
  language: LanguageCode;
  dark: boolean;
  onLanguage: (language: LanguageCode) => void;
  onTheme: () => void;
  t: (key: Parameters<typeof translate>[1]) => string;
}) {
  const [adminToken, setAdminToken] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [notice, setNotice] = useState('');
  const knownUsers = useRef(new Set<string>());
  const receivedInitialUsers = useRef(false);
  const fetchUsers = useCallback(async (announce = false) => {
    if (!adminToken) return;
    try {
      const result = await api<{ users: AdminUser[] }>('/api/admin/users', {
        headers: { 'X-Admin-Token': adminToken },
      });
      if (announce && receivedInitialUsers.current) {
        const newUsers = result.users.filter((user) => !knownUsers.current.has(user.id));
        if (newUsers.length) setNotice(`${newUsers.length} ${t(newUsers.length === 1 ? 'newRegistration' : 'newRegistrations')}`);
      }
      knownUsers.current = new Set(result.users.map((user) => user.id));
      receivedInitialUsers.current = true;
      setUsers(result.users);
      setAuthorized(true);
      setError('');
    } catch (reason) {
      setAuthorized(false);
      setError(reason instanceof Error ? localizeApiError(reason.message, t) : t('loadUsersError'));
    }
  }, [adminToken, t]);
  useEffect(() => {
    if (!authorized) return;
    const interval = window.setInterval(() => { void fetchUsers(true); }, 15000);
    return () => window.clearInterval(interval);
  }, [authorized, fetchUsers]);
  const filteredUsers = users.filter((user) => `${user.name} ${user.email} ${user.phone} ${user.country} ${user.goal} ${user.activitySummary} ${user.signInStatus}`.toLowerCase().includes(search.toLowerCase()));
  const submit = (event: React.FormEvent) => { event.preventDefault(); knownUsers.current.clear(); receivedInitialUsers.current = false; void fetchUsers(false); };
  const activitySummary = (summary: string) => {
    const match = summary.match(/^(\d+) meals logged · (\d+) steps today$/);
    return match ? `${match[1]} ${t('mealCount')} · ${match[2]} ${t('stepsUnit')} ${t('today')}` : summary;
  };
  const goalLabel = (goal: string) => goal === 'lose' ? t('lose') : goal === 'gain' ? t('gain') : goal === 'maintain' ? t('maintain') : t('notSet');
  return <main className="admin-page"><header className="admin-header"><Brand /><div className="topbar-actions"><LanguageSelect value={language} onChange={onLanguage} label={t('language')} /><ThemeButton dark={dark} onClick={onTheme} label={dark ? t('light') : t('dark')} /></div></header><div className="admin-content"><div className="admin-welcome"><div><span className="eyebrow muted-eyebrow">CALORIEST AI / {t('admin')}</span><h1>{t('admin')}<span className="heading-period">.</span></h1><p>{t('adminDescription')}</p></div><span className="admin-badge"><ShieldCheck size={16} /> {t('secureAccess')}</span></div>
    {!authorized ? <form className="admin-access-card card" onSubmit={submit}><span className="tool-title-icon"><ShieldCheck size={22} /></span><h2>{t('adminAccess')}</h2><p>{t('enterAdminToken')}</p><label className="field"><span>{t('adminToken')}</span><input type="password" autoComplete="current-password" value={adminToken} onChange={(e) => setAdminToken(e.target.value)} required /></label>{error && <p className="inline-error">{error}</p>}<button className="button button-primary" type="submit"><ShieldCheck size={16} /> {t('verifyAccess')}</button></form>
      : <><div className="admin-metrics"><div className="card admin-metric"><span className="soft-icon"><UserRound size={18} /></span><small>{t('totalUsers')}</small><b>{users.length.toLocaleString(language)}</b><span>{t('registeredAccounts')}</span></div><div className="card admin-metric"><span className="soft-icon"><Activity size={18} /></span><small>{t('recentSignIns')}</small><b>{users.filter((user) => user.lastSignInAt && Date.now() - new Date(user.lastSignInAt).getTime() < 7 * 86400000).length.toLocaleString(language)}</b><span>{t('activeLastWeek')}</span></div><div className="card admin-metric"><span className="soft-icon"><Clock3 size={18} /></span><small>{t('liveUpdates')}</small><b>15 {t('seconds')}</b><span>{t('refreshInterval')}</span></div></div><section className="card admin-users-card"><div className="admin-table-heading"><div><h2>{t('users')}</h2><p>{users.length} {t('totalAccounts')}</p></div><div className="admin-table-actions"><label className="admin-search"><Search size={17} /><input placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} /></label><button className="button button-outline" onClick={() => void fetchUsers(true)}><Activity size={15} /> {t('refresh')}</button></div></div>{notice && <div className="admin-notice"><Sparkles size={16} />{notice}<button onClick={() => setNotice('')} aria-label={t('dismiss')}><X size={15} /></button></div>}<div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('nameLabel')}</th><th>{t('email')}</th><th>{t('phone')}</th><th>{t('country')}</th><th>{t('goal')}</th><th>{t('registered')}</th><th>{t('activity')}</th><th>{t('signInStatus')}</th></tr></thead><tbody>{filteredUsers.map((user) => <tr key={user.id}><td><span className="admin-user-name"><i>{user.name.charAt(0).toUpperCase() || 'U'}</i>{user.name || t('newMember')}</span></td><td>{user.email}</td><td>{user.phone || '—'}</td><td>{user.country || '—'}</td><td><span className="goal-pill">{goalLabel(user.goal)}</span></td><td>{new Date(user.registeredAt).toLocaleString(language)}</td><td>{activitySummary(user.activitySummary)}</td><td><span className={`goal-pill ${user.lastSignInAt ? 'signed-in-pill' : ''}`}>{user.lastSignInAt ? t('signedIn') : t('neverSignedIn')}</span><small className="sign-in-date">{user.lastSignInAt ? new Date(user.lastSignInAt).toLocaleString(language) : '—'}</small></td></tr>)}</tbody></table>{!filteredUsers.length && <div className="table-empty">{search ? t('noUsersMatch') : t('noRegistrations')}</div>}</div><div className="admin-table-footer"><span>{t('autoRefreshRecords')}</span><span>{filteredUsers.length} {t('shown')}</span></div></section></>}
  </div></main>;
}

export default App;
