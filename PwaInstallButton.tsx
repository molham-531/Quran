import { useEffect, useState } from 'react'
import { Download, Share2, X } from 'lucide-react'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export default function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [installed, setInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
  )
  const [isIos, setIsIos] = useState(false)

  useEffect(() => {
    const platform = navigator.userAgent.toLowerCase()
    setIsIos(/iphone|ipad|ipod/u.test(platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

    const onBeforeInstall = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
      setHelpOpen(false)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (installed) return null

  const install = async () => {
    if (!installPrompt) {
      setHelpOpen((open) => !open)
      return
    }
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    setInstallPrompt(null)
    if (choice.outcome === 'accepted') setInstalled(true)
  }

  return (
    <div className="pwa-install-wrap">
      <button className="icon-button pwa-install-button" onClick={() => void install()} aria-label="تثبيت تطبيق وِرد" title="تثبيت التطبيق">
        <Download size={17} /><span>تثبيت</span>
      </button>
      {helpOpen && <div className="pwa-install-help" role="dialog" aria-label="طريقة تثبيت وِرد">
        <button className="pwa-help-close" onClick={() => setHelpOpen(false)} aria-label="إغلاق التعليمات"><X size={14} /></button>
        <strong><Share2 size={14} /> تثبيت وِرد على جهازك</strong>
        <p>{isIos
          ? 'في Safari، اضغط «مشاركة» ثم اختر «إضافة إلى الشاشة الرئيسية».'
          : 'افتح قائمة المتصفح ⋮ واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».'}</p>
      </div>}
    </div>
  )
}
