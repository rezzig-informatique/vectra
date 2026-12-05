# فيكترا Vectra

برنامج رسم متجهي مجاني بواجهة عربية (من اليمين لليسار) على غرار CorelDRAW، يعمل بدون إنترنت
كملف HTML واحد، أو كبرنامج Windows محمول (7 / 10 / 11).
الكود مكتوب بالكامل من الصفر (رخصة MIT) باسم **فاتح رزيق**. لا يحتوي أي كود من برامج أخرى.

## لقطات الشاشة
| المحرر | النص إلى منحنيات | الطباعة |
|---|---|---|
| ![المحرر](docs/shots/01-editor.png) | ![نص عربي](docs/shots/04-text-to-curves.png) | ![الطباعة](docs/shots/03-print-dialog.png) |

| تحرير العقد | إزاحة وحد | PowerClip وظل |
|---|---|---|
| ![عقد](docs/shots/02-node-edit.png) | ![إزاحة](docs/shots/05-offset-stroke.png) | ![powerclip](docs/shots/06-powerclip-shadow.png) |

| الهاتف: لوحة الخصائص | الهاتف: القوائم |
|---|---|
| ![درج](docs/shots/07-mobile-drawer.png) | ![قائمة](docs/shots/08-mobile-menu.png) |

## المزايا
**الرسم والتحرير**
- أشكال: مستطيل (زوايا مستديرة)، قطع/دائرة، مضلع، نجمة، خط مستقيم؛ قلم بيزييه؛ قلم حر مع تنعيم
- تحرير العقد: تحريك، مقابض بيزييه، إدراج/حذف، ناعمة/حادة، إلى خط/منحنى، قطع، إغلاق
- عمليات المسار: اتحاد، تقاطع، طرح، استثناء (تحافظ على المنحنيات بعد إعادة الملاءمة)، دمج وتفكيك
- **إزاحة المسار** (توسيع/تقليص بزوايا مستديرة أو حادة أو مشطوفة)، **تحويل الحد إلى مسار** (يدعم التقطيع)
- **PowerClip** (وضع محتوى داخل حاوية)، **تكرار وتحويل** (Step & Repeat)، تدوير وقلب وتحجيم
- **تتبع الصورة (Trace Bitmap)**: تحويل الصور إلى متجهات ملونة (2 إلى 16 لون)
**النص**
- نص عربي كامل: تشكيل وربط الحروف والحركات واتجاه RTL/LTR المختلط بمحرك HarfBuzz؛ خطوط مضمّنة: Cairo, Tajawal, Amiri, Noto Naskh
- **تحويل النص إلى منحنيات** (Ctrl+Q) بما فيه النص على مسار، ونص على مسار
**اللون والتأثيرات**
- تدرجات خطية وشعاعية بمقابض على اللوحة، RGB وHEX وCMYK، شفافية، حدود متقطعة وأطراف وزوايا
- أنماط مزج (Multiply, Screen…)، تمويه، ظل
**التنظيم**
- طبقات، تجميع، محاذاة وتوزيع، مساطر ودلائل (Guides) مع التقاط، شبكة، وحدات px / mm / cm / in
**الإخراج والطباعة**
- **PDF متجه حقيقي** (المسارات والتدرجات والنصوص متجهة)، جاهز للمطبعة: Bleed وعلامات القص وصناديق TrimBox/BleedBox
- نافذة طباعة النظام (Ctrl+P): ورق A0..A5 وLetter وLegal وTabloid، اتجاه، مقياس، Bleed، علامات قص
- **تقسيم الملصقات الكبيرة** إلى صفحات متداخلة (Poster tiling) للطابعات الصغيرة
- تصدير للقص: **DXF** (R12 بالمليمتر)، **HPGL** (40 وحدة/مم)، **SVG خطوط قص** (للبلوتر وماكينات القص)
- لوحة أوامر (Ctrl+K) للبحث عن أي أمر بالعربية أو الإنجليزية
- دلائل ذكية: التقاط حواف ومراكز الكائنات والصفحة عند التحريك (Alt لتعطيلها مؤقتاً)
- تصدير SVG وPNG، استيراد SVG وPNG/JPG، حفظ/فتح مشروع، تراجع/إعادة، حفظ تلقائي

## الحدود الحالية (بصراحة)
- **لم يُختبر على أجهزة حقيقية**: طابعات، بلوتر، ماكينات قص (يُنصح بتجربة قطعة صغيرة أولاً). الاختبار الآلي يتحقق من ملفات PDF/DXF/HPGL فقط
- لم تُجرَّب نسخة Windows التنفيذية (exe) ولا Windows 7 فعلياً؛ تُبنى في GitHub Actions
- CMYK تحويل حسابي بسيط بدون ملفات ألوان ICC؛ PDF يخرج بنظام RGB (ليس CMYK / PDF-X)
- في PDF: الصور والعناصر ذات التمويه/الظل تُدمج كصور نقطية (وليست متجهة)
- التصدير للقص: الصور تُتجاهل؛ النص يُحوَّل إلى منحنيات أولاً (حدود الخطوط المفتوحة قد تحتاج ضبطاً في برنامج القص)
- تتبع الصور مناسب للشعارات والرسوم؛ الصور الفوتوغرافية تعطي نتائج تقريبية
- عمليات المسار تعتمد على تقسيم المنحنيات ثم إعادة الملاءمة (قد تتغير عدد العقد قليلاً)
- محرك HarfBuzz يعمل عبر WebAssembly: اختُبر على Chrome الحديث؛ لم يُختبر على Chromium 108 (Electron 22 / Windows 7). إن تعذّر تشغيله يبقى النص نصاً ويُدمج في PDF كصورة نقطية
- لا يوجد: صفحات متعددة، شبكة تدرج (Mesh)، تأثيرات Envelope/Perspective، أداة الممحاة، فتح ملفات CDR/AI
- استيراد SVG: لا يدعم clipPath وmask والفلاتر

## اللمس وأندرويد
الواجهة تعمل باللمس: أهداف لمس لا تقل عن 40px، تكبير وتحريك بإصبعين، قوائم تفتح بالنقر (لا شيء يعتمد على الماوس)، لوحة الخصائص درج جانبي على الشاشات الصغيرة، وشريط أدوات سفلي (تراجع، إعادة، Shift لاصق، تبديل التعبئة/الحد بدل النقر الأيمن، Enter، Esc، حذف، تكرار، تجميع، ترتيب، تكبير، لوحة الأوامر). يمكن تغليف `vectra.html` في APK (Capacitor أو ما يشابهه).
حدود صريحة: لم يُختبر على جهاز أندرويد حقيقي ولا WebView (محاكاة لمس في Chrome فقط)؛ لا حساسية ضغط؛ القوائم ولوحة الخصائص ثقيلة على الهاتف الصغير والجهاز اللوحي أفضل؛ مقابض العقد صغيرة؛ `window.print()` قد لا يعمل في WebView فاستعمل تصدير PDF؛ الحفظ والتنزيل يحتاجان دعماً من غلاف APK؛ الدلائل الذكية للتحريك فقط وليس للتحجيم.

## تراخيص الأطراف الثالثة
الكود الخاص بالبرنامج مكتوب من الصفر (MIT). المكوّنات المضمّنة:
- HarfBuzz (رخصة MIT) عبر harfbuzzjs، في `vendor/harfbuzz` (لتشكيل النص واستخراج الخطوط)
- خطوط Cairo وTajawal وAmiri وNoto Naskh Arabic (رخصة SIL OFL) في `assets/fonts` و`assets/fonts-woff`

## التشغيل
افتح `dist/vectra.html` في أي متصفح حديث (بعد `npm run build`)، أو استخدم النسخة المحمولة.

## البناء
```
npm install
npm run build        # ينتج dist/vectra.html (ملف واحد بدون اتصال)
npm test             # اختبارات الوحدات
npm run test:e2e     # اختبار الواجهة في Chrome بدون شاشة (CHROME_PATH)
```
نسخ Windows المحمولة تُبنى عبر GitHub Actions (`.github/workflows/build.yml`) عند إنشاء وسم `v*`:
- `Vectra-<ver>-win7-x64.exe`: Electron 22.3.27 (Chromium 108) لـ Windows 7 و8 و10 و11
- `Vectra-<ver>-win10-11-x64.exe`: Electron حديث (45.x) لـ Windows 10 و11

الكود متوافق مع Chromium 108 ولا يحتاج أي تعديل للإلكترون الأحدث.

---
# Vectra (English)

Free Arabic-first (RTL) vector graphics editor in the spirit of CorelDRAW. It runs fully offline as a single HTML file
or as a portable Windows app (7/10/11). All code is original, MIT licensed, by Fateh Rezzig.

## Screenshots
| Editor | Arabic text to curves | Print dialog |
|---|---|---|
| ![Editor](docs/shots/01-editor.png) | ![Text](docs/shots/04-text-to-curves.png) | ![Print](docs/shots/03-print-dialog.png) |

| Node editing | Offset and stroke | PowerClip and shadow |
|---|---|---|
| ![Nodes](docs/shots/02-node-edit.png) | ![Offset](docs/shots/05-offset-stroke.png) | ![PowerClip](docs/shots/06-powerclip-shadow.png) |

| Phone: properties drawer | Phone: menus |
|---|---|
| ![Drawer](docs/shots/07-mobile-drawer.png) | ![Menu](docs/shots/08-mobile-menu.png) |

## Features
- **Drawing and editing:** rectangle (rounded), ellipse, polygon, star, line, Bezier pen, freehand with smoothing; node editing (move, handles, add/delete, smooth/corner, to line/curve, break, close); knife; eyedropper.
- **Path operations:** union, intersect, subtract, exclude (curve-preserving refit), combine/break apart, path offset (inset/outset), stroke-to-path (with dashes), PowerClip, step and repeat, blend, bitmap trace (2 to 16 colours).
- **Arabic text:** real shaping, ligatures, diacritics and mixed RTL/LTR through HarfBuzz; embedded OFL fonts (Cairo, Tajawal, Amiri, Noto Naskh); text to curves (Ctrl+Q) including text on a path.
- **Colour and effects:** linear and radial gradients with on-canvas handles, RGB/HEX/CMYK inputs, opacity, dashed strokes, blend modes, blur, drop shadow.
- **Organisation:** layers, groups, align and distribute, rulers, guides, grid, px/mm/cm/in, smart guides when moving (Alt bypasses), command palette (Ctrl+K, search any menu command in Arabic or English).
- **Output and print:** real vector PDF with bleed, crop marks, TrimBox/BleedBox; system print dialog (A0..A5, Letter, Legal, Tabloid, orientation, scale, bleed, marks); poster tiling; cutting export (DXF R12 in mm, HPGL at 40 units/mm, red hairline SVG); SVG and PNG export; SVG/PNG/JPG import; project save/open; undo/redo; autosave.

## Touch and Android
The UI is touch-ready: 40px+ targets, pinch zoom, two-finger pan, tap-to-open menus (nothing needs hover), a slide-in properties drawer on small screens, and a bottom touchbar (undo, redo, sticky Shift, fill/stroke toggle in place of right-click, Enter, Esc, delete, duplicate, group, order, zoom, command palette). `vectra.html` can be wrapped into an APK with Capacitor or similar.
Touch limits: not tested on a real Android device or WebView (emulated touch in desktop Chrome only); no stylus pressure; menus and the properties panel are heavy on a small phone, a tablet is better; node handles are small even at 2x; `window.print()` may not work in a WebView, so use PDF export; save and download need support from the APK wrapper (blob downloads, file picker); smart guides work when moving, not when resizing.

## Limits (honest)
- NOT tested on real printers, plotters or cutters (try a small piece first). Automated tests only check the PDF/DXF/HPGL files.
- The Windows exe and Windows 7 were never run; CI builds them.
- CMYK is a simple conversion with no ICC profiles; PDF output is RGB (not CMYK or PDF/X).
- In PDF, images and objects with blur/shadow are rasterised.
- Cut export skips images; text is converted to curves first.
- HarfBuzz runs as WebAssembly: tested on current Chrome, NOT on Chromium 108 (Electron 22 / Win7). If it cannot start, text stays text and the PDF rasterises it.
- Trace Bitmap suits logos and flat art, not photos. Path operations refit curves, so node counts can change.
- Not available: multi-page documents, mesh fill, envelope/perspective, eraser, CDR/AI import. SVG import ignores clipPath, mask and filters.

## Third-party
Original code is MIT. Bundled: HarfBuzz via harfbuzzjs (MIT, `vendor/harfbuzz`); fonts Cairo, Tajawal, Amiri, Noto Naskh Arabic (SIL OFL).

## Build
```
npm install
npm run build      # dist/vectra.html (single offline file)
npm test           # unit tests
npm run test:e2e   # headless Chrome UI + touch tests
```
Windows portable builds run in GitHub Actions on `v*` tags: `Vectra-<ver>-win7-x64.exe` (Electron 22.3.27, Chromium 108) and `Vectra-<ver>-win10-11-x64.exe` (Electron 45.x). The source stays within Chromium 108 features, so the newer Electron needs no changes.
