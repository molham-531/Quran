import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, BookOpen, Eye, EyeOff, LoaderCircle, LogIn, Mail, ShieldCheck } from 'lucide-react'
import App from './App'
import {
  firebaseAuth, firebaseConfigured, GoogleAuthProvider,
  keepAuthOnDevice, loadUserProgress, missingFirebaseConfig, onAuthStateChanged,
  signInWithEmailAndPassword, signInWithPopup, signInWithRedirect,
  signOut, type SavedProgress, type User,
} from './firebase'

type AuthFlow = 'login' | 'signup' | 'reset'
type AuthStep = 'email' | 'code'

async function authCodeRequest(endpoint: string, payload: Record<string, string>) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const result = await response.json().catch(() => ({})) as { error?: string; message?: string }
  if (!response.ok) throw Object.assign(new Error(result.message || 'تعذّر إتمام الطلب.'), { code: result.error })
}

function normalizeCode(value: string) {
  return value
    .replace(/[٠-٩]/gu, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/gu, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/\D/gu, '')
    .slice(0, 6)
}

function authMessage(error: unknown) {
  const code = (error as { code?: string })?.code
  const messages: Record<string, string> = {
    'auth/invalid-email': 'البريد الإلكتروني غير صحيح.',
    'auth/invalid-credential': 'البريد أو كلمة المرور غير صحيحة.',
    'auth/email-already-in-use': 'هذا البريد مسجل بالفعل. سجّل الدخول بدل إنشاء حساب جديد.',
    'auth/weak-password': 'كلمة المرور قصيرة؛ استخدم ٦ أحرف على الأقل.',
    'auth/popup-closed-by-user': 'أُغلق تسجيل Google قبل اكتماله.',
    'auth/popup-blocked': 'المتصفح منع النافذة. اسمح بالنوافذ المنبثقة للموقع أو استخدم التسجيل بالبريد.',
    'auth/unauthorized-domain': 'أضف نطاق الموقع إلى النطاقات المسموح بها في Firebase Authentication.',
    'auth/operation-not-allowed': 'فعّل طريقة تسجيل الدخول هذه من إعدادات Firebase Authentication.',
    'auth/network-request-failed': 'تعذّر الاتصال بـ Firebase. تحقق من الشبكة أو سياسة Knox.',
    'auth/too-many-requests': 'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.',
    'email_not_verified': 'هذا الحساب يحتاج تأكيد البريد. أرسلنا لك إلى خطوة إدخال رمز التأكيد.',
    'invalid_email': 'اكتب بريدًا إلكترونيًا صحيحًا.',
    'email_in_use': 'هذا البريد مسجّل بالفعل. سجّل الدخول بدل إنشاء حساب جديد.',
    'weak_password': 'استخدم كلمة مرور من ٨ أحرف على الأقل.',
    'wrong_code': 'الرمز غير صحيح. تحقق منه وحاول مرة أخرى.',
    'code_expired': 'الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزًا جديدًا.',
    'too_many_code_attempts': 'انتهت محاولات الرمز. اطلب رمزًا جديدًا.',
    'wait_before_resend': 'انتظر دقيقة قبل طلب رمز آخر.',
    'email_rate_limited': 'وصلت إلى الحد المؤقت للرموز. حاول لاحقًا.',
    'ip_rate_limited': 'طلبات كثيرة من هذا الجهاز. حاول بعد قليل.',
    'backend_not_configured': 'إعداد إرسال الرموز غير مكتمل بعد؛ أضف إعدادات الخادم في Vercel.',
    'email_sender_not_configured': 'لم يتم إعداد خدمة إرسال البريد في Vercel بعد.',
    'email_send_failed': 'تعذّر إرسال الرسالة. تحقق من نطاق الإرسال.',
    'identity_request_failed': 'تعذّر إتمام الطلب مع Firebase. تحقق من صلاحيات الخادم.',
  }
  return messages[code ?? ''] ?? (error instanceof Error ? error.message : 'تعذّر تسجيل الدخول. تحقق من بيانات Firebase وإعدادات الحساب.')
}

function FirebaseSetupNotice() {
  return (
    <main className="auth-page" dir="rtl">
      <section className="auth-card setup-card">
        <div className="auth-mark"><BookOpen size={25} /></div>
        <span className="eyebrow">تهيئة مرة واحدة</span>
        <h1>اربط وِرد بمشروع Firebase</h1>
        <p>لا يمكن فتح المصحف قبل إعداد مشروع Firebase وتسجيل الدخول. أضف القيم التالية في ملف <bdi dir="ltr">.env</bdi> ثم أعد تشغيل التطبيق:</p>
        <ul className="firebase-config-list" dir="ltr">{missingFirebaseConfig.map((field) => <li key={field}>VITE_FIREBASE_{field.replace(/[A-Z]/gu, (letter) => `_${letter}`).toUpperCase()}</li>)}</ul>
        <p className="auth-footnote">دليل الإعداد وقواعد حماية Firestore وStorage موجود في <bdi dir="ltr">FIREBASE_SETUP.md</bdi>.</p>
      </section>
    </main>
  )
}

function LoadingGate({ message }: { message: string }) {
  return <main className="auth-page" dir="rtl"><div className="auth-loading"><LoaderCircle className="spin" size={24} /><span>{message}</span></div></main>
}

function LoginScreen() {
  const [flow, setFlow] = useState<AuthFlow>('login')
  const [step, setStep] = useState<AuthStep>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const clearStatus = () => { setError(''); setNotice('') }

  const switchFlow = (next: AuthFlow) => {
    setFlow(next)
    setStep('email')
    setCode('')
    setPassword('')
    setConfirmPassword('')
    clearStatus()
  }

  const requestCode = async () => {
    if (!email.trim()) { setError('اكتب بريدك الإلكتروني أولًا.'); return }
    setBusy(true)
    clearStatus()
    try {
      await authCodeRequest('/api/auth/send-code', { email: email.trim(), purpose: flow })
      setStep('code')
      setNotice(flow === 'signup' ? 'أرسلنا رمز التأكيد إلى بريدك. اكتبه هنا لإنشاء الحساب.' : 'إذا كان البريد مسجّلًا، سيصلك رمز إعادة التعيين خلال لحظات.')
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  const verifyCode = async () => {
    if (!firebaseAuth) return
    if (password.length < 8) { setError('استخدم كلمة مرور من ٨ أحرف على الأقل.'); return }
    if (password !== confirmPassword) { setError('كلمتا المرور غير متطابقتين.'); return }
    setBusy(true)
    clearStatus()
    try {
      await authCodeRequest('/api/auth/verify-code', { email: email.trim(), code, password, purpose: flow })
      await signInWithEmailAndPassword(firebaseAuth, email.trim(), password)
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!firebaseAuth) return
    if (flow !== 'login') {
      if (step === 'email') await requestCode()
      else await verifyCode()
      return
    }
    setBusy(true)
    clearStatus()
    try {
      const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password)
      if (!credential.user.emailVerified && credential.user.providerData.some((provider) => provider.providerId === 'password')) {
        await signOut(firebaseAuth)
        setFlow('signup')
        setStep('email')
        setError('هذا الحساب يحتاج تأكيد البريد. أرسل رمزًا لتأكيده ثم اختر كلمة مرورك.')
      }
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  const loginGoogle = async () => {
    if (!firebaseAuth) return
    setBusy(true)
    clearStatus()
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      if (/Android|iPhone|iPad|Mobile/iu.test(navigator.userAgent)) await signInWithRedirect(firebaseAuth, provider)
      else await signInWithPopup(firebaseAuth, provider)
    } catch (reason) { setError(authMessage(reason)); setBusy(false) }
  }

  const isLogin = flow === 'login'
  const wantsCode = !isLogin && step === 'code'
  const title = flow === 'login' ? 'أهلًا بعودتك' : flow === 'signup' ? 'أنشئ حسابك' : 'إعادة تعيين كلمة المرور'
  const submitLabel = isLogin ? 'تسجيل الدخول' : wantsCode ? flow === 'signup' ? 'تأكيد البريد وإنشاء الحساب' : 'تأكيد الرمز وتغيير كلمة المرور' : flow === 'signup' ? 'إرسال رمز التأكيد' : 'إرسال رمز الاستعادة'

  return (
    <main className="auth-page" dir="rtl">
      <section className="auth-card">
        <div className="auth-brand"><div className="auth-mark"><span>و</span></div><div><strong>وِرد</strong><small>المصحف المجوّد</small></div></div>
        <span className="eyebrow">{flow === 'reset' ? 'استعادة آمنة بالبريد' : 'حسابك يحفظ رحلتك'}</span>
        <h1>{title}</h1>
        <p className="auth-lead">{flow === 'login' ? 'سجّل الدخول لمزامنة موضع القراءة والحفظ وصوت القارئ مع حسابك.' : flow === 'signup' ? 'نرسل رمزًا لبريدك أولًا، ثم تختار كلمة المرور ويدخل حسابك مباشرة.' : 'أدخل بريدك، ثم الرمز الذي يصلك، واختر كلمة مرور جديدة.'}</p>

        {!wantsCode && <>
          <button className="google-auth-button" type="button" onClick={() => void loginGoogle()} disabled={busy}>
            <span className="google-g">G</span>{busy ? 'جارٍ الاتصال…' : 'المتابعة باستخدام Google'}
          </button>
          <div className="auth-separator"><span>{isLogin ? 'أو بالبريد الإلكتروني' : 'أو أكمل بالبريد'}</span></div>
        </>}

        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {!wantsCode && <label>البريد الإلكتروني<div className="auth-input-wrap"><Mail size={16} /><input dir="ltr" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" /></div></label>}
          {wantsCode && <>
            <label>رمز التحقق<div className="auth-input-wrap auth-code-input"><ShieldCheck size={16} /><input dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(normalizeCode(event.target.value))} placeholder="٦ أرقام" /></div></label>
            <p className="auth-code-destination">أرسلنا الرمز إلى <bdi dir="ltr">{email}</bdi></p>
          </>}
          {(isLogin || wantsCode) && <label>{isLogin ? 'كلمة المرور' : 'كلمة المرور الجديدة'}<div className="auth-input-wrap"><ShieldCheck size={16} /><input dir="ltr" type={showPassword ? 'text' : 'password'} autoComplete={isLogin ? 'current-password' : 'new-password'} minLength={isLogin ? 6 : 8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isLogin ? 'كلمة المرور' : '٨ أحرف على الأقل'} /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>}
          {wantsCode && <label>تأكيد كلمة المرور<div className="auth-input-wrap"><ShieldCheck size={16} /><input dir="ltr" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="اكتبها مرة أخرى" /></div></label>}
          {error && <div className="auth-error" role="alert">{error}</div>}
          {notice && <div className="auth-notice" role="status">{notice}</div>}
          <button className="button-primary full-width auth-submit" type="submit" disabled={busy}>{busy ? <LoaderCircle size={17} className="spin" /> : isLogin ? <LogIn size={17} /> : wantsCode ? <ShieldCheck size={17} /> : <Mail size={17} />}{submitLabel}</button>
        </form>

        <div className="auth-secondary-actions">
          {wantsCode ? <>
            <button type="button" onClick={() => { setStep('email'); setCode(''); clearStatus() }}><ArrowRight size={13} /> تغيير البريد</button>
            <button type="button" disabled={busy} onClick={() => void requestCode()}>إعادة إرسال الرمز</button>
          </> : flow === 'login' ? <>
            <button type="button" onClick={() => switchFlow('signup')}>ليس لديك حساب؟ أنشئ حسابًا</button>
            <button type="button" onClick={() => switchFlow('reset')}>نسيت كلمة المرور؟</button>
          </> : <button type="button" onClick={() => switchFlow('login')}>لديك حساب؟ سجّل الدخول</button>}
        </div>
        <p className="auth-footnote">{flow === 'login' ? 'بيانات الحفظ وصوت القارئ مرتبطة بحسابك، ولا تظهر قبل تسجيل الدخول.' : 'الرمز صالح لمدة ١٠ دقائق، ويعمل مرة واحدة فقط. تسجيل Google يظل مباشرًا.'}</p>
      </section>
    </main>
  )
}

export default function AuthGate() {
  const [authReady, setAuthReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [progress, setProgress] = useState<SavedProgress | null>(null)
  const [progressError, setProgressError] = useState(false)

  useEffect(() => {
    const auth = firebaseAuth
    if (!firebaseConfigured || !auth) { setAuthReady(true); return }
    let alive = true
    let generation = 0
    void keepAuthOnDevice().catch(() => undefined)
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      const request = ++generation
      if (!alive) return
      if (nextUser?.providerData.some((provider) => provider.providerId === 'password') && !nextUser.emailVerified) {
        await signOut(auth).catch(() => undefined)
        if (alive && request === generation) { setUser(null); setProgress(null); setAuthReady(true) }
        return
      }
      setUser(nextUser)
      setProgress(null)
      setProgressError(false)
      if (!nextUser) { setAuthReady(true); return }
      try {
        const loaded = await loadUserProgress(nextUser.uid)
        if (alive && request === generation) setProgress(loaded)
      } catch {
        if (alive && request === generation) { setProgress({ ayahs: [] }); setProgressError(true) }
      } finally { if (alive && request === generation) setAuthReady(true) }
    })
    return () => { alive = false; unsubscribe() }
  }, [])

  if (!firebaseConfigured) return <FirebaseSetupNotice />
  if (!authReady) return <LoadingGate message="نتحقق من حسابك…" />
  if (!user) return <LoginScreen />
  if (!progress) return <LoadingGate message="نحمّل حفظك من حسابك…" />
  return <App key={user.uid} uid={user.uid} userLabel={user.displayName || user.email || 'حسابي'} initialProgress={progress} progressError={progressError} onSignOut={() => firebaseAuth && void signOut(firebaseAuth)} />
}
