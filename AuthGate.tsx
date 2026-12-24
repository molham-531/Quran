import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, LoaderCircle, LogIn, Mail, ShieldCheck } from 'lucide-react'
import App from './App'
import type { SavedProgress, User } from './firebase'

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

function EmailVerificationScreen({ user, onVerified, onSignOut, onGuest }: { user: User; onVerified: () => void; onSignOut: () => void; onGuest: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const resendLink = async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      const { sendEmailVerification } = await import('./firebase')
      await sendEmailVerification(user)
      setNotice('أرسلنا رابط تأكيد جديدًا. افتح الرسالة ثم ارجع واضغط «تم تأكيد البريد».')
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  const checkVerification = async () => {
    setBusy(true); setError(''); setNotice('')
    try {
      const { reload } = await import('./firebase')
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
        <div className="auth-secondary-actions"><button type="button" onClick={onSignOut}><ArrowRight size={13} />استخدام حساب آخر</button><button type="button" onClick={onGuest}>متابعة القراءة بدون حساب</button></div>
        <p className="auth-footnote">إذا لم تجد الرسالة، افحص مجلد الرسائل غير المرغوب فيها. بعد التأكيد ستتمكن من حفظ تقدمك ومزامنته.</p>
      </section>
    </main>
  )
}

function LoginScreen({ onGuest }: { onGuest: () => void }) {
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
    clearStatus()
    if (!email.trim()) { setError('اكتب بريدك الإلكتروني أولًا.'); return }
    if (flow === 'signup') {
      if (password.length < 8) { setError('استخدم كلمة مرور من ٨ أحرف على الأقل.'); return }
      if (password !== confirmPassword) { setError('كلمتا المرور غير متطابقتين.'); return }
    }
    setBusy(true)
    try {
      const firebase = await import('./firebase')
      const firebaseAuth = firebase.firebaseAuth
      if (!firebaseAuth) throw new Error('تسجيل الدخول غير مهيأ حاليًا؛ يمكنك متابعة القراءة بدون حساب.')
      if (flow === 'signup') {
        const credential = await firebase.createUserWithEmailAndPassword(firebaseAuth, email.trim(), password)
        await firebase.sendEmailVerification(credential.user)
        setNotice('أنشأنا حسابك وأرسلنا رابط تأكيد إلى بريدك. افتحه لإكمال التسجيل.')
      } else if (flow === 'reset') {
        await firebase.sendPasswordResetEmail(firebaseAuth, email.trim())
        setNotice('إذا كان البريد مسجّلًا، سيصلك رابط لإعادة تعيين كلمة المرور. افتحه واختر كلمة مرور جديدة.')
      } else {
        await firebase.signInWithEmailAndPassword(firebaseAuth, email.trim(), password)
      }
    } catch (reason) { setError(authMessage(reason)) }
    finally { setBusy(false) }
  }

  const loginGoogle = async () => {
    setBusy(true); clearStatus()
    try {
      const firebase = await import('./firebase')
      if (!firebase.firebaseAuth) throw new Error('تسجيل الدخول غير مهيأ حاليًا؛ يمكنك متابعة القراءة بدون حساب.')
      const provider = new firebase.GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      if (/Android|iPhone|iPad|Mobile/iu.test(navigator.userAgent)) await firebase.signInWithRedirect(firebase.firebaseAuth, provider)
      else await firebase.signInWithPopup(firebase.firebaseAuth, provider)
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
        <button className="guest-reading-link" type="button" onClick={onGuest}>متابعة القراءة بدون تسجيل دخول</button>
        <p className="auth-footnote">{isLogin ? 'القراءة متاحة بدون حساب. سجّل الدخول فقط لمزامنة موضعك وحفظ التلاوات سحابيًا.' : isSignup ? 'تأكيد البريد يتيح مزامنة الحفظ والصوت بين أجهزتك.' : 'رابط إعادة التعيين صالح للاستخدام مرة واحدة.'}</p>
      </section>
    </main>
  )
}

function readGuestProgress(): SavedProgress {
  try {
    const value = localStorage.getItem('ward:progress:guest')
    if (!value) return { ayahs: [] }
    const progress = JSON.parse(value) as Partial<SavedProgress>
    return { ayahs: Array.isArray(progress.ayahs) ? progress.ayahs : [], ...(progress.lastRead ? { lastRead: progress.lastRead } : {}) }
  } catch { return { ayahs: [] } }
}

function mergeProgress(account: SavedProgress, guest: SavedProgress): SavedProgress {
  const saved = new Map<string, { surah: number; ayah: number }>()
  for (const ayah of [...account.ayahs, ...guest.ayahs]) saved.set(`${ayah.surah}:${ayah.ayah}`, ayah)
  return { ayahs: [...saved.values()], lastRead: account.lastRead ?? guest.lastRead }
}

function IntroVideo({ onClose, exiting }: { onClose: () => void; exiting: boolean }) {
  return (
    <div
      className={`intro-video-backdrop ${exiting ? 'is-exiting' : ''}`}
      style={{ backgroundColor: '#0f5d4a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      role="dialog"
      aria-modal="true"
      aria-label="شعار ورد"
    >
      <video
        className="intro-video"
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 4%, black 96%, transparent 100%)',
          maskImage: 'linear-gradient(to right, transparent 0%, black 4%, black 96%, transparent 100%)',
        }}
        src="/Quran_logo.mp4"
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={onClose}
        onError={onClose}
        onLoadedMetadata={(event) => { event.currentTarget.playbackRate = 0.72 }}
        aria-label="شعار ورد المتحرك"
      />
    </div>
  )
}



export default function AuthGate() {
  const [user, setUser] = useState<User | null>(null)
  const [emailVerified, setEmailVerified] = useState(false)
  const [progress, setProgress] = useState<SavedProgress | null>(null)
  const [progressError, setProgressError] = useState(false)
  const [guestProgress] = useState(readGuestProgress)
  const [showLogin, setShowLogin] = useState(false)
  const [showVerification, setShowVerification] = useState(false)
  const [showIntro, setShowIntro] = useState(true)
  const [introExiting, setIntroExiting] = useState(false)
  const loginRequested = useRef(false)
  const loadRun = useRef(0)

  const closeIntro = () => {
    if (introExiting) return
    setIntroExiting(true)
    window.setTimeout(() => setShowIntro(false), 1600)
  }
  const signInButton = () => {
    if (user && !emailVerified) setShowVerification(true)
    else { loginRequested.current = true; setShowLogin(true) }
  }

  useEffect(() => {
    let alive = true
    let unsubscribe: () => void = () => {}
    let loadModuleTimer = 0
    const attachAuth = async () => {
      try {
        const firebase = await import('./firebase')
        if (!alive) return
        const auth = firebase.firebaseAuth
        if (!auth) return
        void firebase.keepAuthOnDevice().catch(() => undefined)
        unsubscribe = firebase.onAuthStateChanged(auth, (nextUser) => {
          const passwordUser = nextUser?.providerData.some((provider) => provider.providerId === 'password') ?? false
          const verified = !passwordUser || Boolean(nextUser?.emailVerified)
          setUser(nextUser)
          setEmailVerified(verified)
          setProgress(null)
          setProgressError(false)
          if (!nextUser) {
            setShowVerification(false)
            return
          }
          setShowLogin(false)
          if (!verified) {
            if (loginRequested.current) setShowVerification(true)
            loginRequested.current = false
            return
          }
          setShowVerification(false)
        })
      } catch { /* The local reader remains available if account services cannot load. */ }
    }
    // Let the reader paint before loading Firebase's account and cloud libraries.
    loadModuleTimer = window.setTimeout(() => { void attachAuth() }, 1200)
    return () => { alive = false; window.clearTimeout(loadModuleTimer); unsubscribe() }
  }, [])

  useEffect(() => {
    if (!user || !emailVerified) { setProgress(null); return }
    let active = true
    const run = ++loadRun.current
    setProgress(null)
    void import('./firebase').then(async (firebase) => {
      const loaded = await firebase.loadUserProgress(user.uid)
      if (!active || loadRun.current !== run) return
      const merged = mergeProgress(loaded, readGuestProgress())
      const guestWasMerged = merged.ayahs.length !== loaded.ayahs.length || merged.lastRead !== loaded.lastRead
      if (guestWasMerged) void firebase.saveUserProgress(user.uid, merged).catch(() => undefined)
      setProgress(merged)
    }).catch(() => {
      if (active && loadRun.current === run) { setProgress({ ayahs: [] }); setProgressError(true) }
    })
    return () => { active = false }
  }, [user?.uid, emailVerified])

  const signOut = () => {
    if (!user) return
    void import('./firebase').then(({ firebaseAuth, signOut: signOutUser }) => {
      if (firebaseAuth) return signOutUser(firebaseAuth)
    })
  }

  if (showVerification && user && !emailVerified) {
    return (
      <>
        {showIntro && <IntroVideo onClose={closeIntro} exiting={introExiting} />}
        <EmailVerificationScreen user={user} onVerified={() => { setEmailVerified(true); setShowVerification(false) }} onSignOut={signOut} onGuest={() => setShowVerification(false)} />
      </>
    )
  }
  if (showLogin && !user) {
    return (
      <>
        {showIntro && <IntroVideo onClose={closeIntro} exiting={introExiting} />}
        <LoginScreen onGuest={() => setShowLogin(false)} />
      </>
    )
  }
  if (user && emailVerified && progress) {
    return (
      <>
        {showIntro && <IntroVideo onClose={closeIntro} exiting={introExiting} />}
        <App key={user.uid} uid={user.uid} userLabel={user.displayName || user.email || 'حسابي'} initialProgress={progress} progressError={progressError} onSignIn={signInButton} onSignOut={signOut} />
      </>
    )
  }
  return (
    <>
      {showIntro && <IntroVideo onClose={closeIntro} exiting={introExiting} />}
      <App key="guest" uid={null} userLabel="قارئ" initialProgress={guestProgress} progressError={false} onSignIn={signInButton} onSignOut={signOut} />
    </>
  )
}
