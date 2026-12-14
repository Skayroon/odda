<div dir="rtl">

# عُدّة · Odda

**ثماني أدوات احترافية لمن يشتغل بالذكاء الاصطناعي، في برنامج واحد مجاني يعمل على جهازك.**

بدون حساب، بدون اشتراك، بدون إنترنت. نصوصك وملفاتك ما تطلع من جهازك.

## التحميل

### ⬇️ [حمّل odda.zip](https://github.com/Skayroon/odda/releases/latest/download/odda.zip)

1. حمّل الملف وفك الضغط.
2. افتح المجلد `odda` واضغط مرتين على `index.html`.

تنفتح الأدوات في متصفحك وتشتغل بدون إنترنت. ما فيه تثبيت ولا تحذيرات حماية، ويشتغل على ويندوز وماك ولينكس.

أو جرّبه مباشرة بدون تحميل: **https://skayroon.github.io/odda/**

### ملف تشغيل واحد (اختياري)

| النظام | الملف |
|---|---|
| ويندوز | [odda-windows.exe](https://github.com/Skayroon/odda/releases/latest/download/odda-windows.exe) |
| لينكس | [odda-linux](https://github.com/Skayroon/odda/releases/latest/download/odda-linux) |

شغّل الملف، وتنفتح لك الأدوات في المتصفح على عنوان محلي (`127.0.0.1`). خلّ نافذة البرنامج مفتوحة وأنت تشتغل، وسكّرها لما تخلص.

> ملفات التشغيل غير موقّعة رقمياً، فويندوز قد يحذّر منها (SmartScreen) أو يحظرها تماماً (Smart App Control). إذا صار معك كذا استخدم `odda.zip` فوق.

## الأدوات

| # | الأداة | وش تسوي |
|---|---|---|
| 1 | **درع الخصوصية** | يستبدل الإيميلات، أرقام الجوال، الهوية، الآيبان، البطاقات، ومفاتيح الـ API برموز مثل `[EMAIL_1]` قبل ما تلصق النص في أي نموذج. وبعد ما يرد النموذج يرجّع بياناتك الأصلية في الرد. |
| 2 | **كاشف النص المخفي** | يكشف الحروف غير المرئية اللي يقرؤها النموذج وما تشوفها أنت: تعليمات مدسوسة (prompt injection) بحروف Unicode Tag، حروف بلا عرض، وقلب اتجاه النص. ويفك الرسالة المخفية ويعرضها لك. |
| 3 | **مُصلح JSON** | يصلح الـ JSON اللي يرجّعه النموذج مكسور: شرح قبله وبعده، علامات ```، فواصل زائدة، تنصيص مفرد، `True/None`، أو رد مقطوع في النص. ويعطيك قائمة بكل إصلاح. |
| 4 | **طبيب بيانات التدريب** | يفحص ملف JSONL قبل الـ fine-tuning: أسطر مكسورة، أدوار خطأ، ردود فاضية، أمثلة مكررة، وتقدير التوكنز. ويطلّع نسخة نظيفة. |
| 5 | **محوّل الصيغ** | يحوّل بيانات التدريب بين CSV (من إكسل) و JSONL بصيغة `messages` و ShareGPT و Alpaca. |
| 6 | **مقسّم نصوص RAG** | يقسّم المستند على حدود طبيعية (فقرة ثم جملة) مع تداخل، ويعرض كل مقطع عشان تشوف وين وقع الحد. يفهم علامات الترقيم العربية. |
| 7 | **مقارن البرومبتات** | يقارن نسختين من برومبت أو ردّين من نموذجين كلمة بكلمة، مع نسبة التشابه. |
| 8 | **مولّد الدفعات** | برومبت واحد فيه `{{متغيرات}}` + جدول CSV = برومبت لكل صف بصيغة JSONL جاهزة لـ Batch API. |

كل أداة فيها زر «مثال» يعبّيها ببيانات تجريبية عشان تشوفها تشتغل مباشرة.

## حدود لازم تعرفها

- **درع الخصوصية** يعتمد على أنماط (regex) وأرقام تحقق، فيلقط الصيغ المعروفة فقط. ما يعرف الأسماء والعناوين إلا إذا كتبتها في خانة «كلمات تخفيها دائماً». راجع الناتج قبل اللصق.
- **عدّ التوكنز تقريبي** وليس tokenizer حقيقي. ينفع لتقدير الحجم، لا لحساب الفاتورة.
- **مُصلح JSON** يخمّن قصد النموذج. إذا كان الرد مقطوعاً فالبيانات الناقصة ناقصة، ما يخترعها.
- **طبيب بيانات التدريب** يفحص البنية، ما يحكم على جودة المحتوى.

## التشغيل من المصدر

يحتاج Python 3.9 أو أحدث، بدون أي مكتبات إضافية:

</div>

```bash
git clone https://github.com/Skayroon/odda
cd odda
python odda.py
```

<div dir="rtl">

بناء ملف التشغيل بنفسك:

</div>

```bash
pip install pyinstaller
pyinstaller --onefile --name odda --add-data "app:app" odda.py
```

<div dir="rtl">

## للمطورين

كل منطق الأدوات في ملف واحد بدون اعتماديات: [`app/core.js`](app/core.js). دوال صافية تشتغل في المتصفح وفي Node، فتقدر تستعملها في مشروعك مباشرة:

</div>

```js
const Odda = require('./app/core.js');

const { text, map } = Odda.redact('راسلني على omar@example.com');
// text: 'راسلني على [EMAIL_1]'
Odda.restore('تم الإرسال إلى [EMAIL_1]', map);

Odda.repairJson("{name: 'x', tags: [1, 2,]").value;   // { name: 'x', tags: [1, 2] }
Odda.scanHidden(untrustedText).hiddenMessage;          // decoded smuggled text, if any
```

<div dir="rtl">

الاختبارات:

</div>

```bash
node --test tests/core.test.js
```

<div dir="rtl">

## المساهمة

عندك أداة تحتاجها في شغلك وما لقيتها مجاناً؟ افتح issue واشرح الحالة. والـ pull requests مرحّب بها، خصوصاً:

- أنماط جديدة لدرع الخصوصية (هويات ومفاتيح لدول وخدمات أخرى)
- صيغ بيانات تدريب إضافية
- ترجمة الواجهة

## الرخصة

MIT

</div>

---

## English

**Odda** (Arabic *عُدّة*, "toolkit") bundles eight offline tools for people who work with LLMs into one free program. No account, no server: the executable serves a local page on `127.0.0.1` and everything runs in your browser.

1. **Privacy Shield**: reversible redaction of emails, phones, IDs, IBANs, cards and API keys before you paste text into a model, then restores them in the reply.
2. **Hidden Text Scanner**: finds invisible Unicode (tag characters, zero-width, bidi overrides) used for prompt injection, and decodes smuggled messages.
3. **JSON Repair**: fixes model-emitted JSON (prose around it, code fences, trailing commas, single quotes, Python literals, truncation) and lists each repair.
4. **Fine-tuning Data Doctor**: validates JSONL training files, flags bad roles, empty replies and duplicates, and exports a clean file.
5. **Dataset Converter**: CSV, chat `messages` JSONL, ShareGPT and Alpaca.
6. **RAG Chunker**: boundary-aware splitting with overlap and a visual preview; understands Arabic punctuation.
7. **Prompt Diff**: word-level diff with a similarity score.
8. **Batch Prompt Builder**: `{{variable}}` template plus CSV rows to Batch-API-style JSONL.

Token counts are estimates, and redaction is pattern-based: review the output before relying on it. The interface is Arabic; the logic in [`app/core.js`](app/core.js) is dependency-free and usable from Node.
