/* اختبار jsdom لمساعد الشجرة (window.__ftAsst): القرابة (B)، المناسبات والعمر (C)، والإضافة بالمحادثة (D).
   يعمل على بيانات البذرة (p_root وما تحته) بلا أي شبكة: كل نداءات fetch مُستبدلة (stub).
   التشغيل (jsdom لازم يكون متاحًا بجانب المشروع أو في node_modules):
     /workspace/.runtime/node/bin/node test/assistant.mjs
   لا يكتب شيئًا خارج localStorage وهمي في jsdom. */
import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';

const HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('PASS | ' + name); }
  else { fail++; console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const noArDigits = s => !/[\u0660-\u0669\u06F0-\u06F9]/.test(String(s == null ? '' : s));
/* سياق الصفحة: jsdom نظيف، بلا شبكة، وبجلسة زائر (مشاهدة) أو مالك حسب الحالة */
async function boot(opts = {}) {
  const errors = [];
  const dom = new JSDOM(HTML, {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(window) {
      window.addEventListener('error', e => errors.push(String(e.message)));
      window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + String(e.reason)));
      window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}', headers: { get: () => null } });
      window.localStorage.setItem('ft:cloud:v1', JSON.stringify({
        url: 'https://example.supabase.co', key: 'sb_publishable_test', workspace: 'test', enabled: false
      }));
      if (opts.session) window.localStorage.setItem('ft:session:v1', JSON.stringify(opts.session));
      else if (!opts.locked) window.sessionStorage.setItem('ft:guest', '1');
      const anyObj = new Proxy(function () {}, {
        get: (t, p) => { if (p === 'width') return 10; if (p === 'height') return 10; return anyObj; },
        apply: () => anyObj
      });
      window.HTMLCanvasElement.prototype.getContext = () => anyObj;
    }
  });
  const w = dom.window;
  await sleep(opts.wait || 320);
  return { dom, w, doc: w.document, errors, A: w.__ftAsst };
}
const OWNER = { role: 'owner', name: 'أيمن', pid: null, treeId: null, at: Date.now() };

/* ---------- ١) بلا بوابة: لا زر ولا جواب يُرسم قبل الدخول ---------- */
{
  const ctx = await boot({ locked: true });
  const btn = ctx.doc.getElementById('ftAsstBtn');
  const log = ctx.doc.getElementById('ftAsstLog');
  ok(!!ctx.A && ctx.A.version === '1.0.0', 'المساعد محمّل ويُعرّف نفسه عبر window.__ftAsst', ctx.A && ctx.A.version);
  ok(!btn.classList.contains('on') && btn.hidden === true, 'الزر العائم مخفي قبل فتح البوابة');
  ok(log && log.children.length === 0, 'لا أسماء ولا رسائل مرسومة قبل البوابة');
  ok(ctx.w.eval('gateOpen()') === false, 'البوابة مقفلة في هذه النسخة (تحقق من شرط الإخفاء)', String(ctx.w.eval('gateOpen()')));
  ok(ctx.errors.length === 0, 'لا أخطاء JS عند التحميل المقفل', ctx.errors.join(' | '));
  ctx.dom.window.close();
}

/* ---------- ٢) دور المشاهدة: قراءة فقط ---------- */
const g = await boot({});
{
  const { A, w } = g;
  ok(w.eval("myRole()") === 'viewer', 'جلسة الزائر = مشاهدة فقط', w.eval("myRole()"));
  ok(g.doc.getElementById('ftAsstBtn').classList.contains('on'), 'الزر يظهر بعد فتح البوابة');
  ok(w.eval('people.length') === 19, 'بيانات البذرة محمّلة (19 شخصًا)', String(w.eval('people.length')));

  let r = A.answer('مين أولاد سالم؟');
  ok(/عمر/.test(r.text) && /هند/.test(r.text) && r.text.includes('(2)'), 'B · «مين أولاد سالم؟» ← عمر وهند (2)', r.text);

  r = A.answer('أضف خالد بن سالم المولود 1980');
  ok(/مشاهدة فقط/.test(r.text) && !r.preview, 'دور المشاهدة: الإضافة مرفوضة بلا بطاقة معاينة', r.text);
  ok(w.eval('people.length') === 19, 'محاولة الإضافة بدور المشاهدة لم تغيّر البيانات');
}

/* ---------- ٣) سؤال القرابة: التكرار، الجيل الثالث، الأخت لأب، الزوجة الخارجية، عدم الصلة ---------- */
{
  const { A } = g;
  let r = A.answer('من هو ابن محمد؟');
  ok(r.options.length === 2, 'B · الاسم المكرر «محمد» ← خياران بدل التخمين', JSON.stringify(r.options.map(o => o.label)));
  ok(r.options.some(o => /1964/.test(o.label)) && r.options.some(o => /2016/.test(o.label)),
    'B · الخياران يميّزان بسنة الميلاد (1964 / 2016)', JSON.stringify(r.options.map(o => o.label)));

  r = A.answer('وش قرابة سارة من محمد؟');
  ok(r.options.length === 2, 'B · قرابة سارة بمحمد: التكرار يُسأل عنه');
  const pick = r.options.find(o => /1964/.test(o.label));
  const rel = A.answer('وش قرابة سارة من محمد؟', pick.opts);
  ok(/أب\./.test(rel.text), 'B · محمد (1964) أب لسارة — الاتجاه: الثاني بالنسبة للأول', rel.text);
  ok(/بنت/.test(rel.text), 'B · والاتجاه المعاكس مذكور أيضًا (سارة بنت محمد)', rel.text);
  ok(/المسار:/.test(rel.text), 'B · مسار القرابة يُعرض', rel.text);

  let sib = A.answer('وش قرابة هند من عمر؟');
  ok(/أخ لأب/.test(sib.text) && /أخت لأب/.test(sib.text), 'B · الأخت لأب: هند وعمر (أب واحد بلا أم مسجّلة)', sib.text);

  let wife = A.answer('وش قرابة نورة من محمد؟');
  const wifePick = wife.options.find(o => /1964/.test(o.label));
  const wife2 = wifePick ? A.answer('وش قرابة نورة من محمد؟', wifePick.opts) : wife;
  ok(/زوج\./.test(wife2.text) && /زوجة\./.test(wife2.text), 'C · الزوجة من خارج الشجرة: زوج/زوجة لا نسب', wife2.text);

  let none = A.answer('وش قرابة ريم من نورة؟');
  ok(/لا توجد صلة قرابة مسجّلة داخل الشجرة/.test(none.text), 'B · بلا صلة ← النص الصريح', none.text);

  let grand = A.answer('كم حفيد لعبدالله؟');
  ok(grand.options.length === 2, 'B · «عبدالله» مكرر (جيلان) ← سؤال بالخيارات');
  const rootPick = grand.options.find(o => /1938/.test(o.label));
  const grand2 = A.answer('كم حفيد لعبدالله؟', rootPick.opts);
  ok(/\(7\)/.test(grand2.text), 'B · حفيد الجذر عبدالله (1938) ← 7 أحفاد', grand2.text);
  ok(/تركي/.test(grand2.text) && /لينا/.test(grand2.text), 'B · الأحفاد من فرع فهد حاضرون (تركي ولينا)', grand2.text);

  let sib2 = A.answer('مين أخوان فيصل؟');
  ok(/\(2\)/.test(sib2.text) && /عبدالله/.test(sib2.text) && /سارة/.test(sib2.text), 'B · أخوان فيصل: عبدالله وسارة', sib2.text);

  /* الأسماء الكاملة التي تكتبها الأسئلة السريعة: «الاسم بن الأب» */
  const full1 = A.answer('مين أولاد سالم بن عبدالله؟');
  ok(!full1.options.length && /عمر/.test(full1.text), 'B · «سالم بن عبدالله» يُطابق الاسم الكامل لا كلمة «عبدالله» وحدها', full1.text);
  const full2 = A.answer('كم حفيد لـسالم بن عبدالله؟');
  ok(!full2.options.length && /سلمان/.test(full2.text), 'B · «لـسالم بن عبدالله»: لام ملتصقة + حرف ربط «بن»', full2.text);
  const full3 = A.answer('وش قرابة هند بنت سالم من سالم بن عبدالله؟');
  ok(!full3.options.length && /أب\./.test(full3.text), 'B · قرابة بالاسم الكامل للطرفين بلا التباس', full3.text);
}

/* ---------- ٤) أحفاد الأحفاد والجيل الثالث/الرابع ---------- */
{
  const { A, w } = g;
  const kidsOmar = A.kids('p_b4').map(p => p.name);
  ok(kidsOmar.includes('سلمان بن عمر'), 'B · الجيل الرابع: عمر ← سلمان', kidsOmar.join('، '));
  const grandRoot = A.grand('p_root').map(p => p.id);
  ok(grandRoot.includes('p_b7') && grandRoot.length === 7, 'B · أحفاد الجذر: 7 (أبناء أبنائه)', grandRoot.join(','));
  const gg = A.answer('وش قرابة محمد من عبدالله؟', { force: [{ gi: 0, id: 'p_c1' }, { gi: 1, id: 'p_root' }] });
  ok(/حفيد الحفيد/.test(gg.text), 'B · حفيد الحفيد: محمد (2016) من عبدالله (1938)', gg.text);
  ok(A.depth(w.eval("people.find(p=>p.id==='p_c1')")) === 3, 'B · عمق p_c1 = 3 (الجيل الرابع)');
  ok(A.generations() === 4, 'B · عدد الأجيال 4', String(A.generations()));

  let st = A.answer('كم شخص في الشجرة وكم جيل؟');
  ok(/19 شخصًا/.test(st.text) && /4 أجيال/.test(st.text), 'B · الإحصاء: 19 شخصًا و4 أجيال', st.text);

  let big = A.answer('مين أكبر في الشجرة؟');
  ok(/1938/.test(big.text) && /88 سنة/.test(big.text), 'B · الأكبر: عبدالله 1938 (88 سنة)', big.text);

  let small = A.answer('مين أصغر في الشجرة؟');
  ok(/2022/.test(small.text), 'B · الأصغر: مولود 2022', small.text);

  let line = A.answer('وين موقع تركي في الشجرة؟');
  ok(/الجيل 3/.test(line.text) && /عبدالله بن محمد ← فهد بن عبدالله ← تركي/.test(line.text), 'B · موقع تركي: الجيل 3 مع سلسلة النسب', line.text);

  let nf = A.answer('مين أولاد خالد؟');
  ok(/ما لقيته في الشجرة/.test(nf.text), 'B · اسم غير موجود ← «ما لقيته»', nf.text);
  ok((nf.text.match(/•/g) || []).length === 3, 'B · ويُعرض ثلاثة أسماء قريبة', nf.text);

  let age = A.answer('كم عمر فيصل؟');
  ok(/30 سنة/.test(age.text) && /1996/.test(age.text), 'C · عمر فيصل من سنة الميلاد = 30', age.text);
  ok(/اليوم والشهر غير مسجّلين/.test(age.text), 'C · لا يُخترع يوم ميلاد من سنة فقط', age.text);
}

/* ---------- ٥) المناسبات ---------- */
{
  const { A, w } = g;
  w.eval(`events.push({id:'evT', title:'لقاء العائلة', date:'${isoDays(5)}', place:'الرياض', attendees:['p_a1','p_b2']});
          events.push({id:'evM', title:'زواج ابنة سالم', date:'${isoDays(40)}', place:'جدة', attendees:['p_a2']});
          renderEvents();`);
  let wk = A.answer('وش المناسبات هذا الأسبوع؟');
  ok(/لقاء العائلة/.test(wk.text) && /بعد 5 أيام/.test(wk.text), 'C · مناسبات الأسبوع: «لقاء العائلة» بعد 5 أيام', wk.text);
  ok(/الحضور:/.test(wk.text), 'C · الحضور يُذكر من بيانات المناسبة', wk.text);

  let mo = A.answer('وش المناسبات هذا الشهر؟');
  ok(/لقاء العائلة/.test(mo.text) && !/زواج ابنة سالم/.test(mo.text), 'C · مناسبات الشهر تستثني ما بعد الشهر', mo.text);

  let soon = A.answer('مين مناسبته قريبة؟');
  ok(/لقاء العائلة/.test(soon.text) && /بعد 5 أيام/.test(soon.text), 'C · «مناسبته قريبة» ← أقرب مناسبة باليوم المتبقي', soon.text);

  let per = A.answer('وش مناسبات سارة؟');
  ok(/لقاء العائلة/.test(per.text), 'C · مناسبات شخص: سارة ضمن الحضور', per.text);

  let per2 = A.answer('وش مناسبات سالم؟');
  ok(/ما فيه مناسبات/.test(per2.text) || /قادمة/.test(per2.text), 'C · مناسبات سالم لا تخلط مناسبات غيره', per2.text);
  ok(!/لقاء العائلة/.test(per2.text), 'C · حدث سارة لا يظهر في مناسبات سالم', per2.text);
}
function isoDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const m = d.getMonth() + 1, day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

/* ---------- ٦) الإضافة بالمحادثة: معاينة، تكرار، أب ملتبس، ثم تأكيد واحد ---------- */
{
  const ctx = await boot({ session: OWNER });
  const { A, w } = ctx;
  ok(w.eval('canEdit()') === true, 'جلسة المالك تسمح بالإضافة', w.eval('myRole()'));
  const before = w.eval('people.length');

  let prev = A.answer('أضف خالد بن سالم المولود 1980');
  ok(!!prev.preview && prev.preview.rows.length >= 5, 'D · جملة الإضافة ← بطاقة معاينة بخمسة حقول', JSON.stringify(prev.preview && prev.preview.rows));
  const flat = (prev.preview.rows || []).map(r => r.k + '=' + r.v).join(' | ');
  ok(/الاسم=خالد/.test(flat) && /الأب=سالم بن عبدالله/.test(flat) && /سنة الميلاد=1980/.test(flat), 'D · حقول المعاينة كما ستُحفظ', flat);
  ok(/تأكيد الإضافة/.test(prev.preview.confirm) && /إلغاء/.test(prev.preview.cancel), 'D · زرّا التأكيد والإلغاء');
  ok(w.eval('people.length') === before, 'D · المعاينة لا تكتب شيئًا', String(w.eval('people.length')));

  let amb = A.answer('أضف فهد بن محمد المولود 1990');
  ok(amb.options.length === 2 && !amb.preview, 'D · الأب «محمد» مكرر ← سؤال قبل البطاقة', JSON.stringify(amb.options && amb.options.map(o => o.label)));
  const chose = A.answer('أضف فهد بن محمد المولود 1990', amb.options[0].opts);
  ok(!!chose.preview && /محمد بن عبدالله/.test(chose.preview.rows.map(r => r.v).join(' ')), 'D · بعد اختيار الأب تظهر البطاقة', JSON.stringify(chose.preview && chose.preview.rows));

  let dup = A.answer('أضف عبدالله بن سالم المولود 1970');
  ok(/موجود في الشجرة/.test(dup.preview.note), 'D · الاسم الموجود سلفًا يُنبَّه عنه ويُقترح تمييزه «الاسم بن الأب»', dup.preview.note);

  const res = A.commitAdd(prev.preview.plan);
  ok(res.ok === true, 'D · التأكيد يكتب الشخص فعلًا', JSON.stringify(res));
  ok(w.eval('people.length') === before + 1, 'D · عدد الأفراد زاد واحدًا فقط', String(w.eval('people.length')));
  const added = w.eval("JSON.stringify((people.find(p=>p.id==='" + res.id + "')||{}))");
  const obj = JSON.parse(added);
  ok(obj.name === 'خالد' && obj.parentId === 'p_a2' && obj.birth === 1980, 'D · حُفظ في المكان الصحيح (تحت سالم) بالاسم والسنة', added);
  ok(w.eval("log.slice(-1)[0].act") === 'إضافة', 'D · سجل الشجرة يحمل عملية الإضافة', String(w.eval("log.slice(-1)[0].act")));
  ok(/أُضيف/.test(res.text), 'D · ردّ التأكيد يوضّح ما كُتب', res.text);

  const write2 = A.commitAdd(prev.preview.plan);
  ok(write2.ok === false && w.eval('people.length') === before + 1, 'D · تأكيد ثانٍ لنفس البطاقة لا يكرّر الإضافة', String(w.eval('people.length')));

  ok(ctx.errors.length === 0, 'D · لا أخطاء JS في مسار الإضافة', ctx.errors.join(' | '));
  ctx.dom.window.close();
}

/* ---------- ٧) قاعدة الأرقام: كل مخرجات المساعد 0-9 ---------- */
{
  const { A } = g;
  const qs = ['مين أولاد سالم؟', 'كم حفيد لعبدالله؟', 'كم عمر فيصل؟', 'كم شخص في الشجرة وكم جيل؟',
    'وش المناسبات هذا الأسبوع؟', 'مين أكبر في الشجرة؟', 'وين موقع تركي في الشجرة؟', 'مين أخوان فيصل؟'];
  const bad = qs.filter(q => !noArDigits(A.answer(q).text));
  ok(bad.length === 0, 'قاعدة الأرقام: كل الأجوبة بأرقام إنجليزية 0-9', bad.join(' | '));
}
{
  const { A } = g;
  const chips = A.quickChips();
  ok(chips.length >= 4 && chips.every(c => c.length > 3), 'الأسئلة السريعة تُبنى من أسماء موجودة فعلًا', chips.join(' / '));
  const answered = chips.filter(c => A.answer(c).kind !== 'help' && A.answer(c).kind !== 'notfound');
  ok(answered.length === chips.length, 'كل سؤال سريع يُجاب من البيانات', chips.map(c => c + '→' + A.answer(c).kind).join(' / '));
  g.dom.window.close();
}

console.log('\n' + pass + ' ناجح · ' + fail + ' فاشل');
process.exit(fail ? 1 : 0);
