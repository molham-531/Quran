import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, BookOpen, Eye, EyeOff, LoaderCircle, LogIn, Mail, ShieldCheck } from 'lucide-react'
import App from './App'
import {
  firebaseAuth, firebaseConfigured, GoogleAuthProvider,
  keepAuthOnDevice, loadUserProgress, missingFirebaseConfig, onAuthStateChanged,
  createUserWithEmailAndPassword, reload, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signInWithPopup, signInWithRedirect,
  signOut, type SavedProgress, type User,
} from './firebase'

type AuthFlow = 'login' | 'signup' | 'reset'

function authMessage(error: unknown) {
  const code = (error as { code?: string })?.code ?? ''
  if (code.startsWith('auth/api-key-not-valid')) return 'مفتاح Firebase في الموقع غير صحيح. حدّثنا المفتاح؛ أعد نشر الموقع ثم جرّب مرة أخرى.'
  const messages: Record<string, string> = {
    'auth/invalid-email': 'البريد الإلكتروني غير صحيح.',
    'auth/invalid-credential': 'البريد أو كلمة المرور غير صحيحة.',
    'auth/email-already-in-use': 'هذا البريد مسجّل بالفعل. سجّل الدخول بدل إنشاء حساب جديد.',
    'auth/weak-password': 'استخدم كلمة مرور من ٨ أحرف على الأقل.',
    'auth/popup-closed-by-user': 'أُغلقت نافذة Google قبل اكتمال التسجيل.',
    'auth/popup-blocked': 'المتصفح منع نافذة Google. اسمح بالنوافذ المنبثقة للموقع أو جرّب مرة أخرى.',
    'auth/unauthorized-domain': 'أضف نطاق الموقع إلى Firebase Authentication → Settings → Authorized domains.',
    'auth/unauthorized-continue-uri': 'أضف نطاق الموقع إلى Firebase Authentication → Settings → Authorized domains.',
    'auth/operation-not-allowed': 'فعّل طريقة تسجيل الدخول هذه من Firebase Authentication.',
    'auth/network-request-failed': 'تعذّر الاتصال بـ Firebase. تحقق من الشبكة أو سياسة Knox.',
    'auth/too-many-requests': 'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.',
    'auth/user-disabled': 'هذا الحساب معطّل. تواصل مع إدارة الموقع.',
    'auth/invalid-action-code': 'رابط التأكيد غير صالح أو استُخدم من قبل. اطلب رابطًا جديدًا.',
    'auth/expired-action-code': 'انتهت صلاحية الرابط. اطلب رابطًا جديدًا.',
  }
  return messages[code] ?? (error instanceof Error ? error.message : 'تعذّر إتمام الطلب. تحقق من إعدادات Firebase.')
}

function FirebaseSetupNotice() {
  return (
    <main className="auth-page" dir="rtl">
      <section className="auth-card setup-card">
        <div className="auth-mark"><BookOpen size={25} /></div>
        <span className="eyebrow">تهيئة مرة واحدة</span>
        <h1>اربط وِرد بمشروع Firebase</h1>
        <p>لا يمكن فتح المصحف قبل إعداد مشروع Firebase. أضف القيم التالية في ملف <bdi dir="ltr">.env</bdi> ثم أعد تشغيل التطبيق:</p>
        <ul className="firebase-config-list" dir="ltr">{missingFirebaseConfig.map((field) => <li key={field}>VITE_FIREBASE_{field.replace(/[A-Z]/gu, (letter) => `_${letter}`).toUpperCase()}</li>)}</ul>
        <p className="auth-footnote">دليل الإعداد وقواعد حماية Firestore وStorage موجود في <bdi dir="ltr">FIREBASE_SETUP.md</bdi>.</p>
      </section>
    </main>
  )
}

function LoadingGate({ message }: { message: string }) {
  return <main className="auth-page" dir="rtl"><div className="auth-loading"><LoaderCircle className="spin" size={24} /><span>{message}</span></div></main>
}

function EmailVerificationScreen({ user, onVerified, onSignOut }: { user: User; onVerified: () => void; onSignOut: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const resendLink = async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      await sendEmailVerification(user)
      setNotice('أرسلنا رابط تأكيد جديدًا. افتح الرسالة ثم ارجع واضغط «تم تأكيد البريد».')
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  const checkVerification = async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      await reload(user)
      if (user.emailVerified) onVerified()
      else setError('لم يتم تأكيد البريد بعد. افتح رابط Firebase في الرسالة ثم جرّب ثانية.')
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  return (
    <main className="auth-page" dir="rtl">
      <section className="auth-card">
        <div className="auth-brand"><div className="auth-mark"><span>و</span></div><div><strong>وِرد</strong><small>المصحف المجوّد</small></div></div>
        <span className="eyebrow">تأكيد البريد الإلكتروني</span>
        <h1>افتح رسالة التأكيد</h1>
        <p className="auth-lead">أرسلنا رابطًا إلى <bdi dir="ltr">{user.email}</bdi>. افتح الرابط لتأكيد حسابك، ثم ارجع إلى هذه الصفحة.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        {notice && <div className="auth-notice" role="status">{notice}</div>}
        <div className="auth-verification-actions">
          <button className="button-primary full-width auth-submit" type="button" onClick={() => void checkVerification()} disabled={busy}>
            {busy ? <LoaderCircle size={17} className="spin" /> : <ShieldCheck size={17} />}تم تأكيد البريد، تحقق الآن
          </button>
          <button className="button-secondary full-width" type="button" onClick={() => void resendLink()} disabled={busy}>
            <Mail size={15} />إعادة إرسال رابط التأكيد
          </button>
        </div>
        <div className="auth-secondary-actions"><button type="button" onClick={onSignOut}><ArrowRight size={13} />استخدام حساب آخر</button></div>
        <p className="auth-footnote">إذا لم تجد الرسالة، افحص مجلد الرسائل غير المرغوب فيها. بعد التأكيد ستتمكن من حفظ تقدمك ومزامنته.</p>
      </section>
    </main>
  )
}

function LoginScreen() {
  const [flow, setFlow] = useState<AuthFlow>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const clearStatus = () => { setError(''); setNotice('') }
  const switchFlow = (next: AuthFlow) => {
    setFlow(next); setPassword(''); setConfirmPassword(''); clearStatus()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!firebaseAuth) return
    clearStatus()
    if (!email.trim()) { setError('اكتب بريدك الإلكتروني أولًا.'); return }
    if (flow === 'signup') {
      if (password.length < 8) { setError('استخدم كلمة مرور من ٨ أحرف على الأقل.'); return }
      if (password !== confirmPassword) { setError('كلمتا المرور غير متطابقتين.'); return }
    }
    setBusy(true)
    try {
      if (flow === 'signup') {
        const credential = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password)
        await sendEmailVerification(credential.user)
        setNotice('أنشأنا حسابك وأرسلنا رابط تأكيد إلى بريدك. افتحه لإكمال التسجيل.')
      } else if (flow === 'reset') {
        await sendPasswordResetEmail(firebaseAuth, email.trim())
        setNotice('إذا كان البريد مسجّلًا، سيصلك رابط لإعادة تعيين كلمة المرور. افتحه واختر كلمة مرور جديدة.')
      } else {
        await signInWithEmailAndPassword(firebaseAuth, email.trim(), password)
      }
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  const loginGoogle = async () => {
    if (!firebaseAuth) return
    setBusy(true); clearStatus()
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      if (/Android|iPhone|iPad|Mobile/iu.test(navigator.userAgent)) await signInWithRedirect(firebaseAuth, provider)
      else await signInWithPopup(firebaseAuth, provider)
    } catch (reason) { setError(authMessage(reason)); setBusy(false) }
  }

  const isLogin = flow === 'login'
  const isSignup = flow === 'signup'
  const isReset = flow === 'reset'
  const title = isLogin ? 'أهلًا بعودتك' : isSignup ? 'أنشئ حسابك' : 'إعادة تعيين كلمة المرور'
  const submitLabel = isLogin ? 'تسجيل الدخول' : isSignup ? 'إنشاء الحساب وإرسال رابط التأكيد' : 'إرسال رابط إعادة التعيين'

  return (
    <main className="auth-page" dir="rtl">
      <section className="auth-card">
        <div className="auth-brand"><div className="auth-mark"><span>و</span></div><div><strong>وِرد</strong><small>المصحف المجوّد</small></div></div>
        <span className="eyebrow">{isReset ? 'استعادة آمنة بالبريد' : 'حسابك يحفظ رحلتك'}</span>
        <h1>{title}</h1>
        <p className="auth-lead">{isLogin ? 'سجّل الدخول لمزامنة موضع القراءة والحفظ وصوت القارئ مع حسابك.' : isSignup ? 'أنشئ كلمة مرورك، ثم افتح رابط التأكيد الذي يصلك بالبريد.' : 'أدخل بريدك وسنرسل لك رابطًا آمنًا لاختيار كلمة مرور جديدة.'}</p>

        {!isReset && <>
          <button className="google-auth-button" type="button" onClick={() => void loginGoogle()} disabled={busy}>
            <span className="google-g">G</span>{busy ? 'جارٍ الاتصال…' : 'المتابعة باستخدام Google'}
          </button>
          <div className="auth-separator"><span>{isLogin ? 'أو بالبريد الإلكتروني' : 'أو أنشئ حسابًا بالبريد'}</span></div>
        </>}

        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <label>البريد الإلكتروني<div className="auth-input-wrap"><Mail size={16} /><input dir="ltr" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" /></div></label>
          {(isLogin || isSignup) && <label>{isLogin ? 'كلمة المرور' : 'كلمة المرور'}<div className="auth-input-wrap"><ShieldCheck size={16} /><input dir="ltr" type={showPassword ? 'text' : 'password'} autoComplete={isLogin ? 'current-password' : 'new-password'} minLength={isLogin ? 6 : 8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isLogin ? 'كلمة المرور' : '٨ أحرف على الأقل'} /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>}
          {isSignup && <label>تأكيد كلمة المرور<div className="auth-input-wrap"><ShieldCheck size={16} /><input dir="ltr" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="اكتبها مرة أخرى" /></div></label>}
          {error && <div className="auth-error" role="alert">{error}</div>}
          {notice && <div className="auth-notice" role="status">{notice}</div>}
          <button className="button-primary full-width auth-submit" type="submit" disabled={busy}>{busy ? <LoaderCircle size={17} className="spin" /> : isLogin ? <LogIn size={17} /> : <Mail size={17} />}{submitLabel}</button>
        </form>

        <div className="auth-secondary-actions">
          {isLogin ? <>
            <button type="button" onClick={() => switchFlow('signup')}>ليس لديك حساب؟ أنشئ حسابًا</button>
            <button type="button" onClick={() => switchFlow('reset')}>نسيت كلمة المرور؟</button>
          </> : <button type="button" onClick={() => switchFlow('login')}>لديك حساب؟ سجّل الدخول</button>}
        </div>
        <p className="auth-footnote">{isLogin ? 'بيانات الحفظ وصوت القارئ مرتبطة بحسابك، ولا تظهر قبل تسجيل الدخول.' : isSignup ? 'يجب تأكيد البريد قبل فتح المصحف ومزامنة الحفظ.' : 'رابط إعادة التعيين صالح للاستخدام مرة واحدة.'}</p>
      </section>
    </main>
  )
}

export default function AuthGate() {
  const [authReady, setAuthReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [emailVerified, setEmailVerified] = useState(false)
  const [progress, setProgress] = useState<SavedProgress | null>(null)
  const [progressError, setProgressError] = useState(false)

  useEffect(() => {
    const auth = firebaseAuth
    if (!firebaseConfigured || !auth) { setAuthReady(true); return }
    void keepAuthOnDevice().catch(() => undefined)
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      const passwordUser = nextUser?.providerData.some((provider) => provider.providerId === 'password') ?? false
      setUser(nextUser)
      setEmailVerified(!passwordUser || Boolean(nextUser?.emailVerified))
      setProgress(null)
      setProgressError(false)
      setAuthReady(true)
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    if (!user || !emailVerified) { setProgress(null); return }
    let alive = true
    setAuthReady(false)
    void loadUserProgress(user.uid).then((loaded) => {
      if (alive) setProgress(loaded)
    }).catch(() => {
      if (alive) { setProgress({ ayahs: [] }); setProgressError(true) }
    }).finally(() => { if (alive) setAuthReady(true) })
    return () => { alive = false }
  }, [user?.uid, emailVerified])

  if (!firebaseConfigured) return <FirebaseSetupNotice />
  if (!authReady) return <LoadingGate message="نتحقق من حسابك…" />
  if (!user) return <LoginScreen />
  if (!emailVerified) return <EmailVerificationScreen user={user} onVerified={() => { setEmailVerified(true); setAuthReady(false) }} onSignOut={() => firebaseAuth && void signOut(firebaseAuth)} />
  if (!progress) return <LoadingGate message="نحمّل حفظك من حسابك…" />
  return <App key={user.uid} uid={user.uid} userLabel={user.displayName || user.email || 'حسابي'} initialProgress={progress} progressError={progressError} onSignOut={() => firebaseAuth && void signOut(firebaseAuth)} />
}
