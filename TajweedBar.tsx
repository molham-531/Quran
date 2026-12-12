import { Info } from 'lucide-react'
import { tajweedRules } from './data'
import type { TajweedRule } from './types'

type ColorGroup = {
  id: string
  title: string
  description: string
  example: string
  ids: string[]
  color: string
  infoRuleId: string
  supported: boolean
}

const colorGroups: ColorGroup[] = [
  {
    id: 'madd-natural', title: 'مد طبيعي · حركتان',
    description: 'مدّ أصلي لا يأتي بعده همز أو سكون، ومقداره حركتان.', example: 'الرَّحْمَٰن',
    ids: ['madda-normal'], color: 'var(--rule-madd-natural)', infoRuleId: 'madda-normal', supported: true,
  },
  {
    id: 'madd-permissible', title: 'مد جائز · ٢ أو ٤ أو ٦',
    description: 'المد الجائز المنفصل: حرف المد في آخر كلمة والهمز في أول التالية، ويمدّ ٢ أو ٤ أو ٦ حركات.', example: 'بِمَا أُنْزِلَ',
    ids: ['madda-permissible'], color: 'var(--rule-madd-permissible)', infoRuleId: 'madda-permissible', supported: true,
  },
  {
    id: 'madd-obligatory', title: 'مد واجب متصل · ٤ أو ٥',
    description: 'يأتي الهمز بعد حرف المد في الكلمة نفسها، ومقداره ٤ أو ٥ حركات.', example: 'جَاءَ',
    ids: ['madda-obligatory'], color: 'var(--rule-madd-obligatory)', infoRuleId: 'madda-obligatory', supported: true,
  },
  {
    id: 'madd-necessary', title: 'مد لازم · ٦',
    description: 'يأتي بعد حرف المد سكون أصلي، ومقداره ٦ حركات.', example: 'الضَّالِّينَ',
    ids: ['madda-necessary'], color: 'var(--rule-madd-necessary)', infoRuleId: 'madda-necessary', supported: true,
  },
  {
    id: 'ghunnah', title: 'غُنّة · حركتان',
    description: 'صوت أنفي بمقدار حركتين، يظهر بوضوح في النون والميم المشددتين.', example: 'إِنَّ · ثُمَّ',
    ids: ['ghunnah'], color: 'var(--rule-ghunnah)', infoRuleId: 'ghunnah', supported: true,
  },
  {
    id: 'ikhafa', title: 'إخفاء · مع غُنّة',
    description: 'إخفاء النون الساكنة أو التنوين عند حروف الإخفاء مع غُنّة حركتين. والشفوي: ميم ساكنة قبل باء.', example: 'مِن شَرِّ · تَرْمِيهِمْ بِحِجَارَة',
    ids: ['ikhafa', 'ikhafa-shafawi'], color: 'linear-gradient(90deg,var(--rule-ikhafa),var(--rule-ikhafa-shafawi))', infoRuleId: 'ikhafa', supported: true,
  },
  {
    id: 'idgham', title: 'إدغام · بغُنّة أو بلا',
    description: 'إدخال حرف ساكن في متحرك بعده: بغُنّة حركتين مع «ينمو»، وبلا غُنّة مع اللام والراء.', example: 'مَن يَعْمَل · مِن رَّبِّهِم',
    ids: ['idgham-shafawi', 'idgham-ghunnah', 'idgham-no-ghunnah', 'idgham-mutajanisayn', 'idgham-mutaqaribayn'],
    color: 'linear-gradient(90deg,var(--rule-idgham-shafawi),var(--rule-idgham-ghunnah),var(--rule-idgham-no-ghunnah),var(--rule-idgham-mutajanisayn),var(--rule-idgham-mutaqaribayn))', infoRuleId: 'idgham-ghunnah', supported: true,
  },
  {
    id: 'iqlab', title: 'إقلاب',
    description: 'قلب النون الساكنة أو التنوين ميماً مخفاة عند الباء، مع غُنّة حركتين.', example: 'مِن بَعْد',
    ids: ['iqlab'], color: 'var(--rule-iqlab)', infoRuleId: 'iqlab', supported: true,
  },
  {
    id: 'qalaqah', title: 'قلقلة',
    description: 'الأزرق السماوي لحروف القلقلة الساكنة: قُطْبُ جَدٍّ. يُسمع ارتداد خفيف عند نطق الحرف.',
    example: 'أَحَدْ', ids: ['qalaqah'], color: 'var(--rule-qalaqah)', infoRuleId: 'qalaqah', supported: true,
  },
  {
    id: 'silent', title: 'لا يُنطق',
    description: 'الرمادي للحروف المكتوبة التي لا تُنطق، مثل همزة الوصل واللام الشمسية.',
    example: 'ٱهْدِنَا · الشَّمْس', ids: ['hamza-wasl', 'silent', 'laam-shamsiyah'],
    color: 'var(--rule-silent)', infoRuleId: 'hamza-wasl', supported: true,
  },
]

type Props = {
  active: Record<string, boolean>
  onToggleGroup: (ids: string[]) => void
  onSelect: (rule: TajweedRule) => void
}

export default function TajweedBar({ active, onToggleGroup, onSelect }: Props) {
  const ruleById = new Map(tajweedRules.map((rule) => [rule.id, rule]))
  return (
    <nav className="tajweed-bar" id="tajweed-bar" aria-label="مفتاح ألوان التجويد">
      <div className="legend-title"><span className="legend-rosette">✳</span><span><strong>مفتاح الألوان</strong><small>دار المعرفة</small></span></div>
      <div className="legend-scroll">
        {colorGroups.map((group) => {
          const isOn = group.ids.length === 0 || group.ids.every((id) => active[id] !== false)
          const sourceRule = ruleById.get(group.infoRuleId)!
          const displayRule: TajweedRule = { ...sourceRule, title: group.title, description: group.description, example: group.example, color: group.color, codes: group.ids, supported: group.supported }
          return (
            <div className={`legend-item ${group.supported ? (isOn ? 'legend-enabled' : 'legend-disabled') : 'legend-reference'}`} key={group.id}>
              <button
                className="legend-toggle"
                onClick={() => group.supported && onToggleGroup(group.ids)}
                title={group.supported ? `${isOn ? 'إخفاء' : 'إظهار'} ${group.title}` : `${group.title} · شرح`}
                aria-label={`${group.title}${group.supported ? isOn ? '، ظاهر' : '، مخفي' : '، مرجع تعليمي'}`}
                aria-pressed={group.supported ? isOn : undefined}
                aria-disabled={!group.supported}
              >
                <span className={`legend-dot ${group.color.startsWith('linear-gradient') ? 'legend-dot-gradient' : ''}`} style={{ background: group.color }} />
                <span>{group.title}</span>
              </button>
              <button className="legend-info" onClick={() => onSelect(displayRule)} aria-label={`شرح ${group.title}`}><Info size={12} /></button>
            </div>
          )
        })}
      </div>
    </nav>
  )
}
