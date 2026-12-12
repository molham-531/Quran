import type { SurahMeta, TajweedRule } from './types'

export const fallbackSurahs: SurahMeta[] = [
  'الفَاتِحَة|7','البَقَرَة|286','آل عِمْرَان|200','النِّسَاء|176','المَائِدَة|120','الأَنْعَام|165','الأَعْرَاف|206','الأَنْفَال|75','التَّوْبَة|129','يُونُس|109','هُود|123','يُوسُف|111','الرَّعْد|43','إِبْرَاهِيم|52','الحِجْر|99','النَّحْل|128','الإِسْرَاء|111','الكَهْف|110','مَرْيَم|98','طَه|135','الأَنْبِيَاء|112','الحَجّ|78','المُؤْمِنُون|118','النُّور|64','الفُرْقَان|77','الشُّعَرَاء|227','النَّمْل|93','القَصَص|88','العَنْكَبُوت|69','الرُّوم|60','لُقْمَان|34','السَّجْدَة|30','الأَحْزَاب|73','سَبَأ|54','فَاطِر|45','يس|83','الصَّافَّات|182','ص|88','الزُّمَر|75','غَافِر|85','فُصِّلَت|54','الشُّورَى|53','الزُّخْرُف|89','الدُّخَان|59','الجَاثِيَة|37','الأَحْقَاف|35','مُحَمَّد|38','الفَتْح|29','الحُجُرَات|18','ق|45','الذَّارِيَات|60','الطُّور|49','النَّجْم|62','القَمَر|55','الرَّحْمَن|78','الوَاقِعَة|96','الحَدِيد|29','المُجَادِلَة|22','الحَشْر|24','المُمْتَحَنَة|13','الصَّفّ|14','الجُمُعَة|11','المُنَافِقُون|11','التَّغَابُن|18','الطَّلَاق|12','التَّحْرِيم|12','المُلْك|30','القَلَم|52','الحَاقَّة|52','المَعَارِج|44','نُوح|28','الجِنّ|28','المُزَّمِّل|20','المُدَّثِّر|56','القِيَامَة|40','الإِنْسَان|31','المُرْسَلَات|50','النَّبَأ|40','النَّازِعَات|46','عَبَس|42','التَّكْوِير|29','الانْفِطَار|19','المُطَفِّفِين|36','الانْشِقَاق|25','البُرُوج|22','الطَّارِق|17','الأَعْلَى|19','الغَاشِيَة|26','الفَجْر|30','البَلَد|20','الشَّمْس|15','اللَّيْل|21','الضُّحَى|11','الشَّرْح|8','التِّين|8','العَلَق|19','القَدْر|5','البَيِّنَة|8','الزَّلْزَلَة|8','العَادِيَات|11','القَارِعَة|11','التَّكَاثُر|8','العَصْر|3','الهُمَزَة|9','الفِيل|5','قُرَيْش|4','المَاعُون|7','الكَوْثَر|3','الكَافِرُون|6','النَّصْر|3','المَسَد|5','الإِخْلَاص|4','الفَلَق|5','النَّاس|6',
].map((entry, index) => {
  const [name, count] = entry.split('|')
  return { number: index + 1, name, numberOfAyahs: Number(count) }
})

export const tajweedRules: TajweedRule[] = [
  { id: 'hamza-wasl', codes: ['h'], title: 'همزة الوصل', short: 'لا تُلفظ عند الوصل', description: 'همزة تُنطق عند الابتداء بالكلمة وتسقط في درج الكلام، وتظهر بالرمادي في منهج دار المعرفة.', example: 'ٱهْدِنَا', color: 'var(--rule-silent)', supported: true },
  { id: 'silent', codes: ['s'], title: 'حرف مكتوب لا يُلفظ', short: 'حرف صامت', description: 'حرف مرسوم في المصحف لا يُنطق، ويُشار إليه بالرمادي.', example: 'مِشْكَاة', color: 'var(--rule-silent)', supported: true },
  { id: 'laam-shamsiyah', codes: ['l'], title: 'اللام الشمسية', short: 'لام لا تُلفظ', description: 'تُدغم لام «الـ» في الحرف الشمسي التالي لها، وتظهر بالرمادي.', example: 'الشَّمْس', color: 'var(--rule-silent)', supported: true },
  { id: 'madda-normal', codes: ['n'], title: 'المد الطبيعي', short: 'قصر · درجته الكمونية', description: 'مدّ أصلي بمقدار حركتين، وله في منهج دار المعرفة درجة كمونية خاصة.', example: 'الرَّحْمَٰن', color: 'var(--rule-madd-natural)', supported: true },
  { id: 'madda-permissible', codes: ['p'], title: 'المد الجائز', short: 'منفصل أو عارض', description: 'مدّ جائز، ويظهر بالبرتقالي ضمن درجات المد الأحمر.', example: 'بِمَا أُنْزِلَ', color: 'var(--rule-madd-permissible)', supported: true },
  { id: 'madda-necessary', codes: ['m'], title: 'المد اللازم', short: 'ست حركات · أحمر غامق', description: 'مدّ يأتي بعد حرف المد سكون أصلي، ومقداره ست حركات؛ درجته الأحمر الغامق.', example: 'الضَّالِّينَ', color: 'var(--rule-madd-necessary)', supported: true },
  { id: 'madda-obligatory', codes: ['o'], title: 'المد الواجب المتصل', short: 'وردي فاقع', description: 'يأتي الهمز بعد حرف المد في الكلمة نفسها، ودرجته الوردي الفاقع.', example: 'جَاءَ', color: 'var(--rule-madd-obligatory)', supported: true },
  { id: 'qalaqah', codes: ['q'], title: 'القلقلة', short: 'أزرق سماوي', description: 'اضطراب المخرج عند النطق بأحرف قطب جد الساكنة؛ يميّزها الأزرق السماوي.', example: 'أَحَدْ', color: 'var(--rule-qalaqah)', supported: true },
  { id: 'ikhafa-shafawi', codes: ['c'], title: 'الإخفاء الشفوي', short: 'أخضر مزرق · غنة', description: 'إخفاء الميم الساكنة عند الباء مع بقاء الغنة، ويظهر الأخضر المزرق موضع الغنة.', example: 'تَرْمِيهِمْ بِحِجَارَة', color: 'var(--rule-ikhafa-shafawi)', supported: true },
  { id: 'ikhafa', codes: ['f'], title: 'الإخفاء', short: 'أخضر · غنة', description: 'نطق بين الإظهار والإدغام مع غنة عند حروف الإخفاء؛ موضع الغنة أخضر.', example: 'مِن شَرِّ', color: 'var(--rule-ikhafa)', supported: true },
  { id: 'idgham-shafawi', codes: ['w'], title: 'الإدغام الشفوي', short: 'أخضر فاقع · غنة', description: 'إدغام الميم الساكنة في ميم متحركة مع غنة بمقدار حركتين.', example: 'لَكُم مَّا', color: 'var(--rule-idgham-shafawi)', supported: true },
  { id: 'iqlab', codes: ['i'], title: 'الإقلاب', short: 'بنفسجي', description: 'تقلب النون الساكنة أو التنوين ميماً مخفاة عند الباء مع غنة.', example: 'مِن بَعْد', color: 'var(--rule-iqlab)', supported: true },
  { id: 'idgham-ghunnah', codes: ['a'], title: 'إدغام بغنة', short: 'أخضر فاقع', description: 'إدغام النون الساكنة أو التنوين في حروف ينمو مع غنة بمقدار حركتين.', example: 'مَن يَعْمَل', color: 'var(--rule-idgham-ghunnah)', supported: true },
  { id: 'idgham-no-ghunnah', codes: ['u'], title: 'إدغام بغير غنة', short: 'أخضر فاقع', description: 'إدغام النون الساكنة أو التنوين في اللام أو الراء دون غنة.', example: 'مِن رَّبِّهِم', color: 'var(--rule-idgham-no-ghunnah)', supported: true },
  { id: 'idgham-mutajanisayn', codes: ['d'], title: 'إدغام متجانسين', short: 'أخضر فاقع', description: 'إدغام حرفين اتحدا مخرجاً واختلفا صفةً.', example: 'قَد تَّبَيَّنَ', color: 'var(--rule-idgham-mutajanisayn)', supported: true },
  { id: 'idgham-mutaqaribayn', codes: ['b'], title: 'إدغام متقاربين', short: 'أخضر فاقع', description: 'إدغام حرفين تقاربا في المخرج أو الصفة.', example: 'قُل رَّبِّ', color: 'var(--rule-idgham-mutaqaribayn)', supported: true },
  { id: 'ghunnah', codes: ['g'], title: 'الغنة', short: 'أخضر زيتوني', description: 'صوت يخرج من الخيشوم، ويظهر بالأخضر بمقدار حركتين.', example: 'إِنَّ', color: 'var(--rule-ghunnah)', supported: true },
  { id: 'madda-arid', codes: [], title: 'المد العارض للسكون', short: 'بنفسجي · عند الوقف', description: 'مدّ يقع عند الوقف، ويجمع مع المد الجائز في أوجهه.', example: 'الْعَالَمِينَ', color: 'var(--rule-madda-arid)', supported: false },
  { id: 'tafkhim', codes: [], title: 'الراء المفخّمة', short: 'أزرق غامق', description: 'يُستخدم الأزرق الغامق للراء المفخّمة في مصحف دار المعرفة. إصدار API المستخدم لا يعلّمها بعلامة مستقلة.', example: 'قُرْآن', color: 'var(--rule-tafkhim)', supported: false },
  { id: 'tarqiq', codes: [], title: 'الترقيق', short: 'يُقرأ على الأصل', description: 'لا يرمّز مصحف دار المعرفة الحروف المرققة بلون خاص؛ تُقرأ على أصلها. يختص الأزرق الغامق بالراء المفخّمة.', example: 'بِسْمِ', color: 'var(--rule-tarqiq)', supported: false },
]

export const sampleAyahs = [
  { number: 1, numberInSurah: 1, text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', juz: 1, page: 1 },
  { number: 2, numberInSurah: 2, text: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ', juz: 1, page: 1 },
  { number: 3, numberInSurah: 3, text: 'الرَّحْمَٰنِ الرَّحِيمِ', juz: 1, page: 1 },
  { number: 4, numberInSurah: 4, text: 'مَالِكِ يَوْمِ الدِّينِ', juz: 1, page: 1 },
  { number: 5, numberInSurah: 5, text: 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ', juz: 1, page: 1 },
  { number: 6, numberInSurah: 6, text: 'اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ', juz: 1, page: 1 },
  { number: 7, numberInSurah: 7, text: 'صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ', juz: 1, page: 1 },
]

export const tajweedColors = Object.fromEntries(tajweedRules.map((rule) => [rule.id, rule.color]))
