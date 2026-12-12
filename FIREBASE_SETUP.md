# إعداد Firebase لتطبيق وِرد

## 1. إنشاء قاعدة الحفظ

1. من Firebase Console افتح **Build → Firestore Database → Create database**.
2. اختر **Standard edition**.
3. اترك **Database ID** على `(default)`.
4. اختر `me-central1 (Doha)` إن ظهر، وإلا `europe-west1 (Belgium)`. موقع القاعدة لا يمكن تغييره بعد إنشائها.
5. اختر **Start in production mode** وأكمل الإنشاء.
6. افتح تبويب **Rules**، واستبدل القواعد بمحتوى `firestore.rules` الموجود بجوار هذا الملف، ثم اضغط **Publish**.

تسجل بيانات المستخدم فقط تحت `users/{uid}`، والقواعد تمنع الحساب من قراءة أو تعديل بيانات حساب آخر.

## 2. تفعيل تخزين الصوت للحساب

التطبيق يستخدم Firebase Storage لرفع نسخة واحدة من كل سورة لكل حساب، ثم يستعيدها من الحساب على الأجهزة الأخرى. افتح **Build → Storage → Get started** وأنشئ bucket. قد يطلب Firebase تحويل المشروع إلى خطة **Blaze** وربط حساب فوترة؛ لا تفعّلها قبل مراجعة تسعير التخزين والتنزيلات في مشروعك. بعد إنشاء bucket، انشر محتوى `storage.rules` من تبويب **Rules**.

رفع الملف من مزود الصوت يحتاج أن يسمح مصدر الصوت بطلبات المتصفح من موقع التطبيق (CORS). إذا رفض المصدر هذا الطلب فسيظهر تنبيه بدل إعلان نجاح رفع غير حقيقي. يمكن للمستخدم مع ذلك متابعة الاستماع المباشر إذا كانت الشبكة تسمح.

## 3. إعداد تطبيق الويب

1. افتح **Project settings → General → Your apps**، ثم اختر تطبيق الويب `ward-web` الذي سجلته.
2. إعداد الويب الذي أرسلته موجود بالفعل في `firebase.ts` كإعداد افتراضي؛ لن تحتاج إضافة قيم البيئة إلى Vercel لنفس هذا المشروع.
3. إذا استبدلت مشروع Firebase لاحقًا، استخدم أسماء المفاتيح في `.env.example` داخل ملف `.env` محليًا أو في **Vercel → Project Settings → Environment Variables**.
4. `storageBucket` متوفر في إعداد تطبيقك، لكنه لن يعمل لتخزين الملفات حتى تنشئ Storage bucket. `messagingSenderId` و`measurementId` غير مستخدمين حاليًا.
5. لا تضع ملف service account أو مفتاح Admin SDK في التطبيق. إعدادات Web SDK العامة لا تمنح الصلاحيات؛ قواعد Firebase هي التي تحمي البيانات.
6. أضف `localhost` ونطاق الإنتاج (مثل `quran-531.vercel.app`) إلى **Authentication → Settings → Authorized domains**.
7. فعّل مزوّدي **Google** و**Email/Password** من **Authentication → Sign-in method**. بما أنك فعلتهما بالفعل، لا تحتاج تكرار هذه الخطوة.

## 4. رموز التسجيل واستعادة كلمة المرور

تسجيل البريد يرسل رمزًا من ٦ أرقام صالحًا ١٠ دقائق؛ بعد إدخاله يختار المستخدم كلمة مرور ويدخل تلقائيًا. إعادة التعيين تستخدم رمزًا بالطريقة نفسها. تسجيل Google يظل مباشرًا.

إرسال الرموز يتم من Vercel Functions، وليس من المتصفح. يحتاج الإعداد إلى حساب خدمة مخصص في مشروع Google Cloud، وخدمة إرسال بريد:

1. أنشئ Service Account مخصصًا في مشروع `quran-1bc60`. أعطه صلاحية **Firebase Authentication Admin** وصلاحية **Cloud Datastore User** لقاعدة Firestore. هاتان الصلاحيتان تمكّنان الخادم من إدارة حسابات Firebase وحفظ رموز مؤقتة في Firestore؛ لا تستخدم حساب المالك أو ملفًا بصلاحية Editor.
2. أنشئ مفتاح JSON لحساب الخدمة، ثم ضعه في **Vercel → Project Settings → Environment Variables** باسم `FIREBASE_SERVICE_ACCOUNT_JSON`. أضف القيمتين `FIREBASE_WEB_API_KEY` و`FIREBASE_PROJECT_ID` أيضًا. مفتاح الخدمة سري عالي الصلاحية: لا تضعه في GitHub أو ملف `.env` مرفوع أو محادثة.
3. جهّز Resend، وثبّت نطاقًا تملكه لإرسال البريد، ثم أضف `RESEND_API_KEY` و`AUTH_EMAIL_FROM` في Vercel. عنوان `AUTH_EMAIL_FROM` يجب أن يكون من النطاق الذي وثقته Resend.
4. أعد نشر الموقع بعد إضافة المتغيرات. ملفات `/api/auth/send-code` و`/api/auth/verify-code` تُشغّلها Vercel كدوال خادم.

عنوان البريد ورمز التحقق يُرسلان إلى Resend بغرض توصيل رسالة الرمز. لا يعمل رمز التسجيل أو الاستعادة قبل إضافة إعدادات الخادم ومزوّد البريد. يعيد الخادم ردًا عامًا عند طلب إعادة تعيين بريد غير مسجل لتقليل كشف الحسابات، ويحد الرمز من خمس محاولات ومدة صلاحيته عشر دقائق.

## 5. قواعد Firestore الجاهزة

من تبويب **Rules** في قاعدة البيانات، استخدم هذا المحتوى ثم اضغط **Publish**:

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function verifiedOwner(userId) {
      return request.auth != null
        && request.auth.uid == userId
        && request.auth.token.email_verified == true;
    }

    match /users/{userId}/app/{documentId} {
      allow read, write: if verifiedOwner(userId) && documentId == 'progress';
    }
    match /users/{userId}/audioTracks/{trackId} {
      allow read, write: if verifiedOwner(userId);
    }
  }
}
```

قواعد `storage.rules` تشترط التحقق من البريد أيضًا. عند نشر التحديث، انشر قواعد Firestore وStorage المحدثة حتى لا يستطيع حساب غير مؤكد قراءة بيانات الحفظ أو الصوت.

## 6. المزامنة

موضع القراءة والآيات المحفوظة تُكتب محليًا فورًا وتُزامن إلى Firestore بعد توقف قصير عن القراءة/التنقل. تنزيلات الصوت الخاصة بالحساب تُحفظ في Storage؛ أول تنزيل يرفع الملف إلى الحساب، وتنزيله من جهاز آخر يجلب نسخة الحساب بدل مزود الصوت.
