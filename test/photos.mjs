/* اختبار jsdom للمرحلة 4: صور المناسبات والأرشيف وقواعد الخصوصية.
   يعمل على index.html نفسه بلا شبكة: fetch مُستبدل، ولا Supabase حقيقي، وcanvas مُقلَّد
   بحجم محدَّد لكل نداء حتى تُقاس الأحجام بدقة (thumb ≤40 ك.ب · full ≤220 ك.ب).
   التشغيل:  /workspace/.runtime/node/bin/node test/photos.mjs  (jsdom بجانب المشروع) */
import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';

const HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('PASS | ' + name); }
  else { fail++; console.log('FAIL | ' + name + (extra !== undefined ? ' | ' + extra : '')); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const noAr = s => !/[\u0660-\u0669\u06F0-\u06F9]/.test(String(s == null ? '' : s));
const OWNER = () => ({ role: 'owner', name: 'أيمن', pid: null, treeId: null, at: Date.now(), src: 'creator' });
const PEOPLE = [
  { id: 'p1', name: 'عبدالله بن محمد', gender: 'm', birth: 1950, parentId: null },
  { id: 'p2', name: 'محمد بن عبدالله', gender: 'm', birth: 1975, parentId: 'p1' },
  { id: 'p3', name: 'نورة بنت محمد', gender: 'f', birth: 2000, parentId: 'p2' }
];
/* شجرة اختبار بمعرّف ثابت tk1 حتى تعمل جلسات الأدوار (محرر/مشاهد) على الشجرة نفسها */
function seed(store, evs, settings) {
  store.setItem('ft:trees:v1', JSON.stringify([{ id: 'tk1', name: 'شجرة الاختبار', made: Date.now(), code: 'INF-PHT' }]));
  store.setItem('ft:current', 'tk1');
  store.setItem('ft:tree:tk1', JSON.stringify({
    people: PEOPLE,
    events: evs || [],
    log: [],
    settings: Object.assign({ hideFemale: false, hideFemalePhotos: false, role: 'super', creatorId: 'p1', canvasBg: 'dark', dialCode: '966', members: {} }, settings || {}),
    trash: []
  }));
}

/* سياق صفحة نظيف: بلا شبكة، مع canvas مُقلَّد بأحجام من __ftSizes بالترتيب */
async function boot(opts = {}) {
  const errors = [];
  const dom = new JSDOM(HTML, {
    url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true,
    virtualConsole: (() => {
      const vc = new VirtualConsole();
      vc.on('jsdomError', e => {
        const m = String(e && e.message);
        if (!/HTMLMediaElement|Not implemented|Could not parse CSS|css/i.test(m)) errors.push('jsdom: ' + m);
      });
      return vc;
    })(),
    beforeParse(window) {
      window.addEventListener('error', e => errors.push(String(e.message)));
      window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + String(e.reason)));
      window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}', headers: { get: () => null } });
      window.localStorage.setItem('ft:cloud:v1', JSON.stringify({ url: 'https://test.supabase.co', key: 'sb_publishable_test', workspace: 'ph-test', enabled: false }));
      seed(window.localStorage, opts.events, opts.settings);
      window.localStorage.setItem('ft:session:v1', JSON.stringify(opts.session || OWNER()));
      const ctx = new Proxy({ fillRect() {}, drawImage() {} }, {
        get: (t, p) => (p in t ? t[p] : () => {}),
        set: (t, p, v) => { t[p] = v; return true; }
      });
      window.HTMLCanvasElement.prototype.getContext = () => ctx;
      window.HTMLCanvasElement.prototype.toDataURL = function (type, q) {
        window.__ftCanvas = window.__ftCanvas || [];
        window.__ftCanvas.push({ w: this.width, h: this.height, q: Number(q) });
        const sizes = window.__ftSizes || [2000];
        const i = window.__ftSizesAt || 0;
        window.__ftSizesAt = i + 1;
        const bytes = sizes[Math.min(i, sizes.length - 1)];
        const ch = String.fromCharCode(65 + (i % 26));
        return 'data:image/jpeg;base64,' + ch.repeat(Math.ceil(bytes * 4 / 3));
      };
      window.createImageBitmap = async () => ({
        width: window.__ftW || 4000, height: window.__ftH || 3000,
        close() { window.__ftClosed = (window.__ftClosed || 0) + 1; }
      });
      if (opts.before) opts.before(window);
    }
  });
  const w = dom.window;
  await sleep(opts.wait || 380);
  return { dom, w, doc: w.document, errors, q: s => w.document.querySelector(s), ev: s => w.eval(s) };
}
const jfile = (w, name, type, bytes) => {
  const f = new w.File([new w.Uint8Array(Math.max(1, bytes || 64))], name || 'photo.jpg', { type: type || 'image/jpeg' });
  return f;
};
const bigFile = (w, name) => {
  const f = jfile(w, name || 'huge.jpg', 'image/jpeg', 64);
  Object.defineProperty(f, 'size', { value: 26214401, configurable: true });
  return f;
};
const thumbBytes = 30000, fullBytes = 200000, blurBytes = 900;   /* مضاعفات 3 لتكون مقاسات base64 مضبوطة */
const SIZES = [thumbBytes, fullBytes, blurBytes];
async function addFiles(c, files, sizes) {
  let q = sizes;
  if (!q) { q = []; for (let i = 0; i < files.length; i++) q.push(thumbBytes, fullBytes, blurBytes); }
  c.w.__ftSizes = q;
  c.w.__ftSizesAt = 0;
  return await c.w.ftAddFiles(files);
}
/* مناسبة فيها صور محفوظة، تُبنى بضغط حقيقي عبر المسودة والحفظ */
async function makeEventWithPhotos(c, n, extra) {
  c.ev("$('#evTitle').value='مناسبة الصور'; $('#evDate').value='2024-06-06'; $('#evPlace').value='الرياض';");
  const files = [];
  for (let i = 0; i < (n || 3); i++) files.push(jfile(c.w, 'p' + (i + 1) + '.jpg'));
  await addFiles(c, files);
  if (extra) extra(c);
  c.ev("$('#evSave').onclick()");
  await sleep(60);
  return c.ev('events[events.length-1]');
}
const md = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return p(d.getMonth() + 1) + '-' + p(d.getDate()); };

/* ============ ١) حساب الأبعاد والضغط ============ */
{
  ok(typeof null === 'object', 'A · بداية المجموعة');
  const fit1 = await (async () => {
    const c = await boot();
    const r1 = c.w.ftPhotoFit(4000, 3000, 360);
    const r2 = c.w.ftPhotoFit(300, 200, 360);
    const r3 = c.w.ftPhotoFit(0, 0, 360);
    ok(r1 && r1.w === 360 && r1.h === 270, 'A · fit: الصورة الكبيرة تُصغَّر لضلع أقصى 360 (نسبة محفوظة)', JSON.stringify(r1));
    ok(r2 && r2.w === 300 && r2.h === 200, 'A · fit: الصورة الصغيرة لا تُكبَّر', JSON.stringify(r2));
    ok(r3 === null, 'A · fit: أبعاد صفرية تُرفض');
    c.dom.window.close();
    return true;
  })();
  ok(fit1 === true, 'A · اختبارات fit اكتملت');
}
{
  const c = await boot();
  c.w.__ftSizes = SIZES; c.w.__ftSizesAt = 0;
  const ph = await c.w.ftCompressFile(jfile(c.w, 'صورة.jpg'));
  const t = c.w.ftDataUrlBytes(ph.thumb), f = c.w.ftDataUrlBytes(ph.full);
  ok(t === thumbBytes && t <= 40960, 'A · المصغّرة تحت سقف 40 ك.ب', t);
  ok(f === fullBytes && f <= 225280, 'A · الكاملة تحت سقف 220 ك.ب', f);
  ok(c.w.__ftCanvas[0].w === 360 && c.w.__ftCanvas[0].h === 270, 'A · المصغّرة تُرسم بـ360×270', JSON.stringify(c.w.__ftCanvas[0]));
  ok(c.w.__ftCanvas[1] && c.w.__ftCanvas[1].w === 1400 && c.w.__ftCanvas[1].q === 0.7, 'A · الكاملة تُرسم بضلع 1400 وجودة 0.7', JSON.stringify(c.w.__ftCanvas[1]));
  ok(!!ph.blur && c.w.ftDataUrlBytes(ph.blur) <= 3072, 'A · غلاف blur صغير للصور الخاصة');
  ok(c.w.__ftClosed === 1, 'A · تُغلق الصورة المفكوكة بعد الاستعمال (لا تسريب ذاكرة)');
  ok(!/svg|image\/png/.test(ph.thumb) && /^data:image\/jpeg;base64,/.test(ph.thumb), 'A · الإخراج JPEG معاد الترميز (يسقط أي بيانات وصفية)');
  c.dom.window.close();
}
{ /* حجم أول يتجاوز السقف ثم يخفّض الجودة */
  const c = await boot();
  c.w.__ftSizes = [50000, thumbBytes, fullBytes, blurBytes]; c.w.__ftSizesAt = 0;
  const ph = await c.w.ftCompressFile(jfile(c.w, 'كثيفة.jpg'));
  ok(c.w.ftDataUrlBytes(ph.thumb) === thumbBytes, 'A · بعد تخفيض الجودة تدخل المصغّرة تحت 40 ك.ب', c.w.ftDataUrlBytes(ph.thumb));
  ok(c.w.__ftCanvas[0].q === 0.62 && c.w.__ftCanvas[1].q < 0.62, 'A · المحاولة الأولى بالجودة 0.62 ثم تُخفّض', JSON.stringify(c.w.__ftCanvas.slice(0, 2)));
  ok(c.w.__ftCanvas[0].w === 360 && c.w.__ftCanvas[0].h === 270, 'A · الضلع الأقصى للمصغّرة 360 دائمًا');
  c.dom.window.close();
}
{ /* حجم أول يتجاوز السقفين ثم يدخل */
  const c = await boot();
  let err = null;
  c.w.__ftSizes = [900000]; c.w.__ftSizesAt = 0;
  try { await c.w.ftCompressFile(jfile(c.w, 'ضخمة.jpg')); } catch (e) { err = e; }
  ok(err && /40|220/.test(err.message), 'A · ما ينضغط داخل الحد يُرفض برسالة تذكر الحدود', err && err.message);
  c.dom.window.close();
}
{ /* ملف ليس صورة */
  const c = await boot();
  let err = null;
  try { await c.w.ftCompressFile(jfile(c.w, 'ملاحظات.txt', 'text/plain')); } catch (e) { err = e; }
  ok(err && /مو صورة/.test(err.message) && /ملاحظات\.txt/.test(err.message), 'A · ملف غير صورة يُرفض برسالة واضحة', err && err.message);
  c.dom.window.close();
}
{ /* ملف أكبر من 25 م.ب */
  const c = await boot();
  let err = null;
  try { await c.w.ftCompressFile(bigFile(c.w, 'كبيرة.jpg')); } catch (e) { err = e; }
  ok(err && /25/.test(err.message), 'A · ملف أكبر من 25 م.ب يُرفض بالسبب', err && err.message);
  c.dom.window.close();
}
{ /* صورة تالفة */
  const c = await boot();
  c.w.createImageBitmap = async () => { throw new Error('bad'); };
  try { c.w.URL.createObjectURL = () => { throw new Error('no blob'); }; } catch (e) {}
  let err = null;
  try { await c.w.ftCompressFile(jfile(c.w, 'تالفة.jpg')); } catch (e) { err = e; }
  ok(err && /ما قدرنا نقرأ/.test(err.message), 'A · صورة تالفة تُرفض برسالة واضحة', err && err.message);
  c.dom.window.close();
}

/* ============ ٢) المسودة: السقف، الوسوم، الترتيب، الحذف ============ */
{
  const c = await boot();
  const files = [];
  for (let i = 0; i < 7; i++) files.push(jfile(c.w, 'p' + i + '.jpg'));
  const added = await addFiles(c, files);
  ok(added.length === 6 && c.ev('FT_DRAFT.items.length') === 6, 'A · سقف 6 صور للمناسبة يُطبَّق', added.length);
  ok(/الحد 6/.test(c.q('#evPhotoMsg').textContent), 'A · رسالة سقف 6 صور واضحة', c.q('#evPhotoMsg').textContent);
  ok(c.q('#evPhotoPick').disabled === true, 'A · زر الإضافة يتعطّل عند بلوغ 6');
  ok(c.q('#evPhotoGrid').querySelectorAll('.phDraft').length === 6, 'A · المسودة تعرض 6 بطاقات معاينة');
  /* الوسوم */
  c.w.ftDraftTag(0, 'women');
  c.w.ftDraftTag(1, 'priv');
  ok(c.ev('FT_DRAFT.items[0].women') === true && c.ev('FT_DRAFT.items[1].priv') === true, 'A · وسم «فيها نساء» و«خاصة» يُحفظان في المسودة');
  ok(c.q('#evPhotoGrid').querySelectorAll('.phTagBtn.on').length === 2, 'A · الوسوم تظهر مفعّلة على البطاقات');
  ok(c.w.ftDraftTag(0, 'women') === false && c.ev('FT_DRAFT.items[0].women') === false, 'A · الوسم يُلغى بضغطة ثانية');
  c.w.ftDraftTag(0, 'women');
  /* الترتيب */
  const firstId = c.ev('FT_DRAFT.items[0].id');
  c.w.ftDraftMoveBy(0, 1);
  ok(c.ev('FT_DRAFT.items[1].id') === firstId, 'A · تأخير الصورة يبدّل ترتيبها');
  c.w.ftDraftMove(1, 0);
  ok(c.ev('FT_DRAFT.items[0].id') === firstId, 'A · إرجاع الصورة لمكانها');
  /* الحذف من المسودة */
  const usedBefore = c.w.ftDraftBytes(c.ev('FT_DRAFT.items'));
  c.w.ftDraftRemove(2);
  const usedAfter = c.w.ftDraftBytes(c.ev('FT_DRAFT.items'));
  ok(c.ev('FT_DRAFT.items.length') === 5 && usedBefore - usedAfter > 0, 'A · حذف صورة من المسودة ينقص العدد ويحرّر حجمها', usedBefore + '→' + usedAfter);
  /* عدّاد الحصة */
  const txt = c.q('#evQuotaText').textContent;
  ok(/صورك: 5 صورة/.test(txt) && /من 3\.5 م\.ب/.test(txt) && noAr(txt), 'B · العدّاد يعرض العدد والحصة بأرقام إنجليزية', txt);
  ok(noAr(c.q('#evPhotoCount').textContent), 'B · عدّاد المسودة بأرقام إنجليزية', c.q('#evPhotoCount').textContent);
  /* تصفير النموذج يفرّغ المسودة */
  c.w.resetEventForm();
  ok(c.ev('FT_DRAFT.items.length') === 0 && c.q('#evPhotoGrid').innerHTML === '', 'A · إلغاء النموذج يفرّغ المسودة');
  ok(c.errors.length === 0, 'A · لا أخطاء JS في مسار المسودة', c.errors.join(' | '));
  c.dom.window.close();
}

/* ============ ٣) الحفظ: الشجرة، حمولة المزامنة، السجل، التراجع ============ */
{
  const c = await boot({ events: [{ id: 'ev0', title: 'غداء', date: '2023-01-01', place: 'جدة', attendees: ['p1'], details: '' }] });
  c.ev("$('#evTitle').value='زفاف'; $('#evDate').value='2025-03-03'; $('#evPlace').value='مكة';");
  await addFiles(c, [jfile(c.w, 'a.jpg'), jfile(c.w, 'b.jpg')]);
  c.ev("$('#evPeople').querySelectorAll('.chip')[0].classList.add('on')");
  c.ev("$('#evSave').onclick()");
  await sleep(80);
  const ev0 = c.ev('JSON.stringify(events.find(e=>e.title==="زفاف"))');
  const saved = JSON.parse(ev0);
  ok(saved && saved.photos && saved.photos.length === 2, 'A · الصور تُحفظ داخل المناسبة', ev0 && ev0.slice(0, 80));
  ok(saved.attendees.length === 1 && saved.date === '2025-03-03', 'A · بقية حقول المناسبة لم تتأثر');
  const stored = JSON.parse(c.w.localStorage.getItem('ft:tree:tk1'));
  ok(stored.events.find(e => e.title === 'زفاف').photos.length === 2, 'A · الصور مكتوبة في localStorage مع الشجرة');
  ok(c.ev('FT_DRAFT.items.length') === 0, 'A · المسودة تُفرَّغ بعد الحفظ');
  ok(c.ev("log.some(l=>l.act==='صور المناسبة')"), 'E · إضافة الصور تُسجَّل في السجل باسم من أضاف');
  const pay = c.w.buildPayload();
  ok(pay && pay.data && pay.data['tk1'].events.find(e => e.title === 'زفاف').photos.length === 2, 'E · الصور داخل حمولة المزامنة (فتدخل rev تلقائيًا)');
  ok(c.w.__udt.canUndo() === true, 'E · الحفظ صار خطوة قابلة للتراجع');
  c.w.__udt.undo();
  await sleep(80);
  ok(c.ev('events.filter(e=>e.title==="زفاف").length') === 0, 'E · التراجع يرجع الحالة قبل المناسبة مع صورها');
  ok(c.errors.length === 0, 'E · لا أخطاء JS في مسار الحفظ/التراجع', c.errors.join(' | '));
  c.dom.window.close();
}

/* ============ ٤) المعرض الكسول والعارض ============ */
{
  const c = await boot();
  const evObj = await makeEventWithPhotos(c, 3);
  const evId = evObj.id;
  const list = c.q('#evList');
  ok(list.querySelectorAll('.phTile').length === 3, 'C · بطاقة المناسبة تعرض 3 صور مصغّرة');
  const markup = c.ev('ftEventPhotosHTML(events[events.length-1])');
  ok(/data-psrc=/.test(markup) && !/(^|[\s"])src="data:image/.test(markup), 'C · المصغّرات تُرسَل كسولًا عبر data-psrc (لا src في الوسم)');
  ok(String(markup).indexOf(c.ev('events[events.length-1].photos[0].full')) === -1, 'C · الوسم لا يحمل الحجم الكامل لأي صورة');
  const full0 = c.ev('events[events.length-1].photos[0].full');
  ok(c.doc.body.innerHTML.indexOf(full0) === -1, 'C · الحجم الكامل ليس في الصفحة قبل فتح العارض');
  ok(c.ev('document.querySelectorAll("#evList img[src^=\'data:\']").length') > 0, 'C · بديل بلا IntersectionObserver يحقن المصغّرة فورًا');
  /* فتح العارض */
  const opened = c.w.ftOpenViewer(evId, c.ev('events[events.length-1].photos[1].id'));
  await sleep(30);
  ok(opened === true && c.q('#photoViewer').classList.contains('on'), 'C · العارض يُفتح من الصورة المطلوبة');
  ok(c.q('#pvImg').getAttribute('src') === c.ev('events[events.length-1].photos[1].full'), 'C · العارض يحمّل الحجم الكامل عند الفتح فقط');
  ok(/الصورة 2 من 3/.test(c.q('#pvCount').textContent) && noAr(c.q('#pvCount').textContent), 'C · عدّاد الصور داخل العارض بأرقام إنجليزية', c.q('#pvCount').textContent);
  c.q('#pvNext').onclick();
  ok(c.ev('FT_VIEW.i') === 2, 'C · السهم التالي ينقل للصورة الثالثة');
  c.q('#photoViewer').dispatchEvent(new c.w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  ok(c.ev('FT_VIEW.i') === 0, 'C · لوحة المفاتيح: ArrowLeft يتنقل (RTL)');
  c.q('#photoViewer').dispatchEvent(new c.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  ok(!c.q('#photoViewer').classList.contains('on') && !c.q('#pvImg').getAttribute('src'), 'C · Escape يغلق العارض ويُنزل الصورة من DOM');
  ok(typeof c.q('#pvDownload').onclick === 'function', 'C · زر تنزيل الصورة موجود وفعّال');
  const blob = c.w.ftDataUrlBlob(c.ev('events[events.length-1].photos[0].full'));
  ok(blob && blob.type === 'image/jpeg' && blob.size === fullBytes, 'C · التنزيل يبني صورة JPEG بالحجم الصحيح', blob && blob.size);
  ok(c.errors.length === 0, 'C · لا أخطاء JS في العارض', c.errors.join(' | '));
  c.dom.window.close();
}

/* ============ ٥) الخصوصية: «فيها نساء» و«خاصة» ودور المشاهدة ============ */
{
  const c = await boot();
  const evObj = await makeEventWithPhotos(c, 3);
  /* وسم الأولى «فيها نساء» والثانية «خاصة» */
  c.ev("events[events.length-1].photos[0].women = true; events[events.length-1].photos[1].priv = true; saveE(); renderEvents();");
  const list = c.q('#evList');
  ok(list.querySelectorAll('.phTile').length === 3, 'D · المالك يرى الصور الثلاث رغم الوسمين');
  ok(/اعرض الصورة/.test(list.innerHTML), 'D · الصورة «الخاصة» تعرض غلافًا مكتوبًا عليه «اعرض الصورة»');
  const privSrc = c.ev("events[events.length-1].photos[1].blur");
  const privImg = list.querySelector('.phTile.priv img');
  ok(privImg.getAttribute('src') === privSrc, 'D · الغلاف الضبابي يستعمل نسخة blur لا الصورة نفسها');
  ok(privImg.getAttribute('src') !== c.ev('events[events.length-1].photos[1].thumb'), 'D · المصغّرة الحقيقية للخاصة لا تُحقن في البطاقة');
  /* تفعيل إخفاء صور النساء: المالك/الأدمن يبقى يراها */
  c.ev("settings.hideFemalePhotos = true; saveS(); renderEvents();");
  ok(c.q('#evList').querySelectorAll('.phTile').length === 3, 'D · المالك يرى صور «فيها نساء» ولو كان الإعداد مفعّلًا');
  /* محرر: تُحجب «فيها نساء» ولا يرى «خاصة» */
  const ed = await boot({
    session: { role: 'editor', name: 'محرر', pid: 'p2', treeId: 'tk1', src: 'google', at: Date.now() },
    settings: { hideFemalePhotos: true },
    events: [{ id: 'evx', title: 'عيد', date: '2025-01-01', place: 'الطائف', details: '', attendees: ['p1'], photos: c.ev('JSON.parse(JSON.stringify(events[events.length-1].photos))') }]
  });
  const vis = ed.w.ftVisiblePhotos(ed.ev('events[0]'));
  ok(vis.length === 2, 'D · محرر مع إخفاء صور النساء: تُحجب «فيها نساء» ويبقى غيرها', vis.map(p => p.id).join(','));
  ok(ed.ev('ftHiddenPhotos(events[0])') === 1, 'D · عدّاد المحجوب صحيح');
  ok(/محجوبة/.test(ed.q('#evList').textContent), 'D · البطاقة تنبّه لوجود صور محجوبة');
  ok(ed.doc.body.innerHTML.indexOf(ed.ev('events[0].photos[0].thumb')) === -1, 'D · مصغّرة «فيها نساء» غير محقونة في DOM لمحرر');
  ok(ed.q('#evList .phTile.priv img').getAttribute('src') === c.ev('events[events.length-1].photos[1].blur'), 'D · «خاصة» تبقى غلافًا ضبابيًا للمحرر');
  /* مشاهد: لا يرى «خاصة» ولا «فيها نساء» ولا يفتحها ولو ناداه الرابط */
  const vw = await boot({
    session: { role: 'viewer', name: 'مشاهد', pid: 'p2', treeId: 'tk1', src: 'google', at: Date.now() },
    events: [{ id: 'evy', title: 'عيد', date: '2025-01-01', place: 'الطائف', details: '', attendees: [], photos: c.ev('JSON.parse(JSON.stringify(events[events.length-1].photos))') }]
  });
  ok(vw.w.ftVisiblePhotos(vw.ev('events[0]')).length === 1, 'D · دور المشاهدة: «خاصة» و«فيها نساء» غير ظاهرة، ويبقى غير الموسوم', vw.ev('ftVisiblePhotos(events[0]).map(p=>p.id)'));
  ok(vw.w.ftOpenViewer('evy', vw.ev('events[0].photos[0].id')) === false, 'D · دور المشاهدة لا يفتح «فيها نساء» ولو ناداه الرابط');
  ok(vw.w.ftOpenViewer('evy', vw.ev('events[0].photos[1].id')) === false, 'D · دور المشاهدة لا يفتح «خاصة» ولو ناداه الرابط');
  ok(vw.w.ftOpenViewer('evy', vw.ev('events[0].photos[2].id')) === true, 'D · الصورة غير الموسومة تُفتح للمشاهد');
  ok(vw.doc.body.innerHTML.indexOf(vw.ev('events[0].photos[0].thumb')) === -1 && vw.doc.body.innerHTML.indexOf(vw.ev('events[0].photos[1].thumb')) === -1, 'D · لا أثر لمصغّرات المحجوب في DOM');
  ok(vw.ev('canEditEvents()') === false && vw.q('#evFormCard').style.display === 'none', 'D · نموذج الإضافة مخفي عن المشاهد');
  ok(ed.errors.length === 0 && vw.errors.length === 0, 'D · لا أخطاء JS في مسارات الخصوصية', (ed.errors.concat(vw.errors)).join(' | '));
  ed.dom.window.close(); vw.dom.window.close();
  c.dom.window.close();
}

/* ============ ٦) الحذف والحصة وفشل الحفظ ============ */
{
  const c = await boot();
  const evObj = await makeEventWithPhotos(c, 3);
  const before = c.w.ftPhotoUsage();
  const pid = c.ev('events[events.length-1].photos[0].id');
  const delBytes = c.w.ftPhotoBytes(c.ev('events[events.length-1].photos[0]'));
  const done = c.w.ftDeletePhoto(evObj.id, pid);
  await sleep(50);
  const after = c.w.ftPhotoUsage();
  ok(done === true && c.ev('events[events.length-1].photos.length') === 2, 'B · حذف صورة محفوظة ينقص عدد الصور');
  ok(before.bytes - after.bytes === delBytes, 'B · الحجم يعود بمقدار الصورة المحذوفة', before.bytes + '→' + after.bytes);
  ok(c.ev("log[log.length-1].act === 'حذف صورة'"), 'E · الحذف مسجّل في السجل');
  ok(String(c.ev("log[log.length-1].by")).length > 1, 'E · السجل يذكر من حذف', c.ev("log[log.length-1].by"));
  c.w.__udt.undo();
  await sleep(60);
  ok(c.ev('events[events.length-1].photos.length') === 3, 'E · التراجع يرجع الصورة المحذوفة');
  /* امتلاء المساحة أثناء الحفظ: إرجاع الحالة + رسالة صريحة */
  c.ev("(function(){ if(!window.__ftOrigSet) window.__ftOrigSet = Storage.prototype.setItem; Storage.prototype.setItem = function(k,v){ if(window.__ftDeny && String(k).indexOf('ft:tree:')===0) throw new Error('QuotaExceededError'); return window.__ftOrigSet.call(this,k,v); }; })()");
  c.ev("editEvent(events[events.length-1].id)");
  await addFiles(c, [jfile(c.w, 'extra.jpg')]);
  const draftN = c.ev('FT_DRAFT.items.length');
  c.ev("window.__ftDeny = true");
  c.ev("$('#evSave').onclick()");
  await sleep(60);
  c.ev("window.__ftDeny = false");
  ok(c.ev('events[events.length-1].photos.length') === 3 && draftN === 4, 'B · فشل الحفظ عند الامتلاء يرجّع الحالة السابقة (لا كتابة جزئية)', c.ev('events[events.length-1].photos.length'));
  ok(/امتلأت/.test(c.q('#evPhotoMsg').textContent), 'B · رسالة الامتلاء صريحة في النموذج', c.q('#evPhotoMsg').textContent.slice(0, 60));
  ok(/المساحة امتلأت/.test(c.q('#toastMsg').textContent), 'B · توست الامتلاء يذكر المساحة لا خطأ مبهمًا', c.q('#toastMsg').textContent);
  const stored = JSON.parse(c.w.localStorage.getItem('ft:tree:tk1'));
  ok(stored.events[stored.events.length - 1].photos.length === 3, 'B · المحفوظ فعليًا بقي كما كان (3 صور)');
  /* بعد تحرير المساحة ينجح الحفظ */
  c.ev("$('#evSave').onclick()");
  await sleep(60);
  ok(c.ev('events[events.length-1].photos.length') === 4, 'B · بعد زوال سبب الامتلاء يُحفظ التعديل');
  /* منع التجاوز عند السقف */
  const realBudget = c.ev('FT_PHOTO.BUDGET');
  c.ev('FT_PHOTO.BUDGET = 300000; FT_DRAFT.items = []; ftRenderDraft();');
  const beforeN = c.ev('events[events.length-1].photos.length');
  await addFiles(c, [jfile(c.w, 'zaid.jpg')]);
  ok(c.ev('FT_DRAFT.items.length') === 0 && /وصلت الحصة/.test(c.q('#evPhotoMsg').textContent), 'B · بلوغ السقف يمنع الإضافة برسالة تشرح ما يُحذف', c.q('#evPhotoMsg').textContent.slice(0, 70));
  ok(c.ev('events[events.length-1].photos.length') === beforeN, 'B · المنع عند السقف لا يغيّر بيانات المناسبة');
  c.ev('FT_PHOTO.BUDGET = ' + realBudget + ';');
  ok(c.errors.length === 0, 'B · لا أخطاء JS في مسارات الحذف/الحصة', c.errors.join(' | '));
  c.dom.window.close();
}

/* ============ ٧) صور المحذوفات تدخل في الحساب ============ */
{
  const c = await boot();
  await makeEventWithPhotos(c, 2);
  const before = c.w.ftPhotoUsage();
  c.ev("const d = events.pop(); current.trash.push({ id:'tr1', kind:'event', deletedAt:Date.now(), name:d.title, item:d, links:[], extra:{} }); saveE(); ftPaintQuota();");
  const after = c.w.ftPhotoUsage();
  ok(after.trashN === 2 && after.bytes === before.bytes, 'B · صور المناسبة في المحذوفات تبقى محسوبة في الحصة', JSON.stringify({ n: after.n, trashN: after.trashN }));
  ok(/في المحذوفات/.test(c.q('#evQuotaNote').textContent), 'B · العدّاد يشرح أن المساحة تُحرَّر بالحذف النهائي', c.q('#evQuotaNote').textContent);
  c.dom.window.close();
}

/* ============ ٨) الأرشيف: الخط الزمني والفلاتر و«في مثل هذا اليوم» ============ */
{
  const today = md();
  const c = await boot({
    events: [
      { id: 'a1', title: 'زفاف', date: '2020-' + today, place: 'الرياض', details: '', attendees: ['p1', 'p2'] },
      { id: 'a2', title: 'تخرج', date: '2022-05-05', place: 'جدة', details: '', attendees: ['p3'] },
      { id: 'a3', title: 'زفاف', date: '2024-07-07', place: 'الدمام', details: '', attendees: ['p2'] }
    ]
  });
  c.w.renderArchive();
  await sleep(30);
  ok(c.ev('document.querySelectorAll("#arcList .arcItem").length') === 3, 'C · الأرشيف يعرض المناسبات الثلاث');
  ok(c.ev('document.querySelectorAll("#arcList .arcYear").length') === 3, 'C · الخط الزمني مجمّع بالسنوات');
  const total = c.q('#arcTotal').textContent;
  ok(/الإجمالي: 3 مناسبة/.test(total) && noAr(total), 'C · عدّ إجمالي بأرقام إنجليزية', total);
  ok(c.ev('document.querySelector("#arcYear").options.length') === 4, 'C · فلتر السنوات يُبنى من السنوات الموجودة');
  ok(c.ev('document.querySelector("#arcWho").options.length') === 4, 'C · فلتر المشاركين يُبنى من الحضور');
  /* «في مثل هذا اليوم» تظهر لمناسبة نفس اليوم من سنة سابقة */
  ok(c.q('#arcTodayCard').style.display !== 'none', 'C · «في مثل هذا اليوم» تظهر عند وجود مناسبة مطابقة');
  ok(/زفاف/.test(c.q('#arcToday').textContent) && /قبل/.test(c.q('#arcToday').textContent), 'C · السطر يذكر المناسبة وكم مضى عليها', c.q('#arcToday').textContent.trim().slice(0, 60));
  /* الفلاتر */
  c.ev("FT_ARC.year = '2022'; renderArchive();");
  ok(c.ev('document.querySelectorAll("#arcList .arcItem").length') === 1, 'C · فلتر السنة يصفّي النتائج');
  ok(/المعروض الآن: 1 مناسبة/.test(c.q('#arcTotal').textContent), 'C · العدّاد يوضّح المعروض بعد الفلتر');
  c.ev("FT_ARC.year = ''; FT_ARC.kind = 'زفاف'; renderArchive();");
  ok(c.ev('document.querySelectorAll("#arcList .arcItem").length') === 2, 'C · فلتر النوع يصفّي بالاسم نفسه');
  c.ev("FT_ARC.kind = ''; FT_ARC.who = 'p3'; renderArchive();");
  ok(c.ev('document.querySelectorAll("#arcList .arcItem").length') === 1, 'C · فلتر المشارك يصفّي بمن حضر');
  c.ev("FT_ARC.who = ''; renderArchive();");
  ok(/الحضور: 2/.test(c.q('#arcList').textContent), 'C · البطاقة تعرض عدد الحضور');
  ok(c.errors.length === 0, 'C · لا أخطاء JS في الأرشيف', c.errors.join(' | '));
  c.dom.window.close();
}
{ /* لا قسم فارغ إن لم توجد مناسبة بنفس اليوم */
  const c = await boot({ events: [{ id: 'b1', title: 'غداء', date: '2019-02-02', place: 'أبها', details: '', attendees: [] }] });
  c.w.renderArchive();
  await sleep(20);
  ok(c.q('#arcTodayCard').style.display === 'none', 'C · «في مثل هذا اليوم» لا تُعرض فارغة');
  c.dom.window.close();
}

/* ============ ٩) التصدير: خيار الصور والحجم ============ */
{
  const c = await boot();
  await makeEventWithPhotos(c, 2);
  const withP = c.w.exportPayload({ photos: true });
  const noP = c.w.exportPayload({ photos: false });
  ok(withP.data['tk1'].events[0].photos.length === 2, 'D · التصدير «مع الصور» يضمّ الصور');
  ok(!('photos' in noP.data['tk1'].events[0]) && noP.photos === 'omitted', 'D · التصدير «بلا صور» يشيل الصور ويعلّم الملف');
  const b1 = c.w.ftEstimateExport(true), b0 = c.w.ftEstimateExport(false);
  ok(b1 > b0 && b0 > 0, 'D · حجم الملف يُحسب قبل التنزيل ويفرق بين الخيارين', b0 + '/' + b1);
  c.ev("exportFmt = 'json'; ftPaintExport();");
  ok(c.q('#treePhotosRow').style.display !== 'none' && /الحجم قبل التنزيل/.test(c.q('#treePhotosSize').textContent), 'D · الخيار والحجم ظاهران في نافذة التصدير', c.q('#treePhotosSize').textContent);
  const withText = c.q('#treePhotosSize').textContent;
  c.ev("document.querySelector('#treePhotosRow [data-ph=none]').click()");
  ok(c.ev('FT_EXPORT.photos') === 'none' && c.q('#treePhotosSize').textContent !== withText, 'D · اختيار «بلا صور» يغيّر الحجم المعروض');
  c.ev("exportFmt = 'png'; ftPaintExport();");
  ok(c.q('#treePhotosRow').style.display === 'none', 'D · خيار الصور يخصّ JSON وحده (يُخفى لبقية الصيغ)');
  /* دور المشاهدة: «خاصة» و«فيها نساء» لا تدخل أي تصدير */
  const vw = await boot({
    session: { role: 'viewer', name: 'مشاهد', pid: 'p2', treeId: 'tk1', src: 'google', at: Date.now() },
    events: [{ id: 'evz', title: 'عيد', date: '2025-01-01', place: 'الطائف', details: '', attendees: [], photos: c.ev('JSON.parse(JSON.stringify(events[0].photos))') }]
  });
  vw.ev("events[0].photos[0].women = true; events[0].photos[1].priv = true;");
  const vp = vw.w.exportPayload({ photos: true });
  ok(vp.data['tk1'].events[0].photos.length === 0, 'D · تصدير المشاهد لا يضم «خاصة» ولا «فيها نساء»', vp.data['tk1'].events[0].photos.length);
  vw.dom.window.close();
  ok(c.errors.length === 0, 'D · لا أخطاء JS في التصدير', c.errors.join(' | '));
  c.dom.window.close();
}

/* ============ ١٠) الأرقام والوصولية ============ */
{
  const c = await boot();
  const evObj = await makeEventWithPhotos(c, 1);
  c.w.ftOpenViewer(evObj.id, c.ev('events[0].photos[0].id'));
  await sleep(20);
  const texts = ['#evQuotaText', '#arcQuotaText', '#pvCount', '#evPhotoCount'].map(s => c.q(s) && c.q(s).textContent).join(' | ');
  ok(noAr(texts), 'قاعدة الأرقام: كل الأرقام المعروضة إنجليزية 0-9', texts);
  ok(c.q('#evPhotoPick').tagName === 'BUTTON' && c.q('#pvNext').tagName === 'BUTTON' && c.q('#pvPrev').tagName === 'BUTTON', 'وصولية: أزرار حقيقية للصور والتنقل');
  ok(c.q('#evPhotoPick').getAttribute('type') === 'button' && c.q('#pvNext').getAttribute('aria-label'), 'وصولية: aria-label للتنقل');
  ok(c.q('#evQuotaWrap').getAttribute('role') === 'progressbar' && c.q('#evQuotaWrap').getAttribute('aria-valuenow') !== null, 'وصولية: العدّاد progressbar بقيمة مقروءة');
  c.dom.window.close();
}

console.log('\n' + pass + ' ناجح · ' + fail + ' فاشل');
process.exit(fail ? 1 : 0);
