/* اختبار jsdom للمرحلة 3: التراجع/الإعادة (A)، نقاط الاستعادة (B)، سلة المحذوفات (C)،
   وحصانة الإصدار (D). يعمل على index.html نفسه بلا شبكة: كل نداءات fetch مُستبدلة (stub)
   ولا يلمس أي صف Supabase حقيقي — الصف السحابي في الاختبار مصنوع داخل الذاكرة.
   التشغيل (jsdom لازم يكون متاحًا بجانب المشروع أو في node_modules):
     /workspace/.runtime/node/bin/node test/undo.mjs */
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
const OWNER = () => ({ role: 'owner', name: 'أيمن', pid: null, treeId: null, at: Date.now(), src: 'creator' });

/* سياق صفحة نظيف: بلا شبكة، والسحابة متوقفة إلا في اختبارات الإصدار */
async function boot(opts = {}) {
  const errors = [];
  const dom = new JSDOM(HTML, {
    url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true,
    virtualConsole: (() => {
      const vc = new VirtualConsole();
      vc.on('jsdomError', e => { const m = String(e && e.message); if (!/HTMLMediaElement|Not implemented/.test(m)) errors.push('jsdom: ' + m); });
      return vc;
    })(),
    beforeParse(window) {
      window.addEventListener('error', e => errors.push(String(e.message)));
      window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + String(e.reason)));
      window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}', headers: { get: () => null } });
      window.localStorage.setItem('ft:cloud:v1', JSON.stringify({ url: 'https://test.supabase.co', key: 'sb_publishable_test', workspace: 'udt-test', enabled: !!opts.cloud }));
      if (opts.session === 'guest') window.sessionStorage.setItem('ft:guest', '1');
      else window.localStorage.setItem('ft:session:v1', JSON.stringify(opts.session || OWNER()));
      if (opts.seed) opts.seed(window.localStorage);
      const anyObj = new Proxy(function () {}, {
        get: (t, p) => { if (p === 'width' || p === 'height') return 10; return anyObj; },
        apply: () => anyObj
      });
      window.HTMLCanvasElement.prototype.getContext = () => anyObj;
    }
  });
  const w = dom.window;
  await sleep(opts.wait || 380);
  return { dom, w, doc: w.document, errors, A: w.__udt, q: s => w.document.querySelector(s) };
}
const click = el => { if (el) el.click(); };
const btnIn = (ctx, sel, text) => [...ctx.q(sel).querySelectorAll('button')].find(b => (b.textContent || '').trim().indexOf(text) === 0);
/* stub لسوبابيز: GET يرجّع الصف المعطى، وأي كتابة تُسجَّل وتُنجح */
function sbStub(w, row, calls) {
  const reply = (data, status) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data), headers: { get: () => null } });
  w.fetch = async (url, o = {}) => {
    const method = String(o.method || 'GET').toUpperCase();
    calls.push({ method, url: String(url), body: o.body || '' });
    if (method === 'GET') return reply(row ? [row] : [], 200);
    return reply([], 204);
  };
}

/* ============ ١) التراجع عن إضافة ثم الإعادة ============ */
{
  const c = await boot();
  const before = c.w.eval('people.length');
  c.w.eval("$('#fName').value='سهيل الاختبار'; $('#fParent').value=''; $('#fGender').value='m'; $('#fSave').onclick();");
  await sleep(150);
  const added = c.w.eval('people.length');
  ok(added === before + 1, 'A · الإضافة تزيد الأفراد واحدًا', `${before}→${added}`);
  ok(c.A.canUndo() === true, 'A · بعد الإضافة يوجد ما يُتراجَع عنه');
  ok(!c.q('#udtUndoWrap').classList.contains('udtHide') && !c.q('#udtUndoBtn').classList.contains('udtHide'), 'A · زر التراجع يظهر في شريط القيادة');
  ok(/تراجع/.test(c.q('#toastMsg').textContent), 'A · توست الإضافة فيه زر «تراجع»', c.q('#toastMsg').textContent);
  ok(c.A.undo() === true && c.w.eval('people.length') === before, 'A · التراجع يرجع الأفراد كما كانوا');
  ok(c.w.eval("log[log.length-1].act === 'إضافة'"), 'A · سطر السجل باقٍ بعد التراجع (التراجع لا يمسح التاريخ)');
  ok(c.A.redo() === true && c.w.eval('people.length') === added, 'A · الإعادة ترجع الإضافة');
  ok(c.errors.length === 0, 'A · لا أخطاء JS في مسار الإضافة/التراجع', c.errors.join(' | '));
  c.dom.window.close();
}

/* ============ ٢) التراجع عن تعديل، وفعل جديد يمسح الإعادة ============ */
{
  const c = await boot();
  const pid = c.w.eval('people[1].id');
  const oldName = c.w.eval('people[1].name');
  c.w.eval(`people.find(p=>p.id==='${pid}').name='اسم معدّل'; saveP(); addLog('تعديل بيانات','اسم معدّل');`);
  await sleep(60);
  ok(c.w.eval(`people.find(p=>p.id==='${pid}').name`) === 'اسم معدّل', 'A · التعديل المباشر على البيانات يظهر');
  c.A.undo();
  ok(c.w.eval(`people.find(p=>p.id==='${pid}').name`) === oldName, 'A · التراجع يرجع الاسم القديم', c.w.eval(`people.find(p=>p.id==='${pid}').name`));
  ok(c.A.canRedo() === true, 'A · يوجد ما يُعاد بعد التراجع');
  c.w.eval("$('#fName').value='فعل جديد'; $('#fParent').value=''; $('#fGender').value='m'; $('#fSave').onclick();");
  await sleep(120);
  ok(c.A.canRedo() === false, 'A · فعل جديد بعد التراجع يمسح «الإعادة»');
  c.dom.window.close();
}

/* ============ ٣) تراجع عن حذف: يرجع الفرد وروابط أبنائه ============ */
{
  const c = await boot();
  const pid = c.w.eval("people.find(p => people.filter(x=>x.parentId===p.id).length >= 2 && p.parentId).id");
  const kids = c.w.eval(`JSON.stringify(people.filter(x=>x.parentId==='${pid}').map(x=>x.id))`);
  const n = c.w.eval('people.length');
  c.A.deletePerson(pid);
  await sleep(80);
  click(btnIn(c, '#udtActs', 'نعم'));
  await sleep(200);
  ok(c.w.eval('people.length') === n - 1, 'C · الحذف ينقص الأفراد واحدًا');
  const kidNow = c.w.eval(`JSON.stringify(people.filter(x=>${kids}.includes(x.id)).map(x=>x.parentId))`);
  ok(!JSON.parse(kidNow).includes(pid) && JSON.parse(kidNow).every(x => x !== null), 'C · أبناء المحذوف ليسوا أيتامًا معلّقين', kidNow);
  c.A.undo();
  await sleep(150);
  ok(c.w.eval('people.length') === n, 'A · التراجع عن الحذف يرجع الفرد');
  const kidBack = c.w.eval(`JSON.stringify(people.filter(x=>${kids}.includes(x.id)).map(x=>x.parentId))`);
  ok(JSON.parse(kidBack).every(x => x === pid), 'A · التراجع يرجع روابط الأبناء كما كانت', kidBack);
  ok(c.A.trash().length === 0, 'C · التراجع عن الحذف يسحب العنصر من المحذوفات', JSON.stringify(c.A.trash()));
  c.dom.window.close();
}

/* ============ ٤) سقف المكدّس والتقليم بالحجم ============ */
{
  const c = await boot();
  c.w.eval(`
    people = people.slice(0, 3);
    for(let i = 0; i < 46; i++){
      udtMark('خطوة ' + i);
      people.push({ id: 'tp' + i, name: 'فرد ' + i });
      addLog('إضافة', 'فرد ' + i);
    }
  `);
  await sleep(250);
  const st = c.A.stacks();
  ok(st.undo <= 40 && st.undo >= 1, 'A · سقف المكدّس لا يزيد عن 40 خطوة', String(st.undo));
  ok(st.undo === 40, 'A · المكدّس يمتلئ حتى السقف ثم يُقلَّم الأقدم', String(st.undo));
  const bytes = c.w.eval(`(() => { const o = JSON.parse(localStorage.getItem('ft:undo:' + curId) || '{}'); return JSON.stringify(o).length; })()`);
  ok(bytes > 0 && bytes < 1600 * 1024, 'A · حجم مكدّس التراجع تحت 1.6 م.ب', String(bytes));
  ok(c.w.eval(`localStorage.getItem('ft:undo:' + curId) !== null`), 'A · المكدّس محفوظ لكل شجرة في ft:undo:<treeId>');
  c.dom.window.close();
}

/* ============ ٥) الصلاحيات: المشاهد لا يتراجع ولا يستعيد ولا يحذف ============ */
{
  const c = await boot({ session: 'guest' });
  ok(c.w.eval('myRole()') === 'viewer', 'A · جلسة الزائر دورها «مشاهد»');
  ok(c.q('#udtUndoWrap').classList.contains('udtHide'), 'A · أزرار التراجع مخفية لدور المشاهدة');
  ok(c.A.undo() === false, 'A · التراجع ممنوع لدور المشاهدة ولو نُودي به');
  const n = c.w.eval('people.length');
  /* عنصر محذوف ونقطة استعادة مزروعان مباشرة: الفحص للصلاحية لا لوجود العنصر */
  c.w.eval("current.trash = [{ id:'tr_v', kind:'person', deletedAt: Date.now(), item:{ id:'p_ghost', name:'شبح' }, links:[] }];");
  c.w.eval(`localStorage.setItem('ft:snap:' + curId, JSON.stringify({ v:1, list:[{ id:'sn_v', t:Date.now(), act:'إضافة', people:[{ id:'p_ghost', name:'شبح' }], events:[] }] }))`);
  ok(c.A.trash().length === 1, 'C · تم زرع عنصر محذوف للفحص', JSON.stringify(c.A.trash()));
  ok(c.A.restoreTrash('tr_v') === false && c.w.eval("!people.some(p=>p.id==='p_ghost')"), 'C · استعادة من المحذوفات ممنوعة لدور المشاهدة');
  const pt = c.w.eval('udtRestorePoint("sn_v")');
  ok(pt === false, 'B · استعادة نقطة لدور المشاهدة تُرجع رفضًا', String(pt));
  await sleep(120);
  ok(c.q('#udtModal').classList.contains('on') === false, 'B · لا تُفتح نافذة استعادة لدور المشاهدة');
  const delRes = c.A.deletePerson(c.w.eval('people[1].id'));
  ok(delRes === false, 'C · حذف الفرد ممنوع لدور المشاهدة');
  ok(c.w.eval('people.length') === n, 'A · لا تغيير في البيانات مع محاولات المشاهد');
  c.dom.window.close();
}

/* ============ ٦) نقاط الاستعادة: تُنشأ مع التعديل وتُستعاد ============ */
{
  const c = await boot();
  c.w.eval("$('#fName').value='صالح الاختبار'; $('#fParent').value=''; $('#fGender').value='m'; $('#fSave').onclick();");
  await sleep(150);
  const info = c.A.points();
  ok(info.n >= 1, 'B · التعديل يحفظ نقطة استعادة', String(info.n));
  ok(info.bytes > 0, 'B · النقاط تُقاس بالحجم', String(info.bytes));
  ok(c.w.eval('!!log[log.length-1].s'), 'B · سطر السجل مربوط بنقطة عبر الحقل s');
  const n = c.w.eval('people.length');
  c.w.eval("$('#fName').value='فرد ثانٍ'; $('#fParent').value=''; $('#fGender').value='f'; $('#fSave').onclick();");
  await sleep(150);
  ok(c.w.eval('people.length') === n + 1, 'B · إضافة ثانية تزيد الأفراد');
  c.w.eval("openAdmin('logs')");
  await sleep(120);
  ok(c.q('#logList').innerHTML.indexOf('استعادة هذه النقطة') > -1, 'B · زر «استعادة هذه النقطة» في السجلات');
  ok(noArDigits(c.q('#udtPtInfo').textContent), 'B · سطر حجم النقاط بأرقام إنجليزية', c.q('#udtPtInfo').textContent);
  ok(/\d/.test(c.q('#udtPtInfo').textContent), 'B · سطر النقاط يعرض العدد', c.q('#udtPtInfo').textContent);
  /* استعادة أقدم نقطة (حالة ما قبل الإضافة الثانية) */
  const pid = c.w.eval('udtLoadPoints().list[0].id');
  const p = c.A.restorePoint(pid);
  await sleep(120);
  ok(/استعادة/.test(c.q('#udtTitle').textContent), 'B · الاستعادة تفتح تأكيدًا يعرض التفاصيل', c.q('#udtTitle').textContent);
  ok(/الأفراد/.test(c.q('#udtBody').textContent) && /المناسبات/.test(c.q('#udtBody').textContent), 'B · التأكيد يعرض عدد الأفراد والمناسبات قبل وبعد');
  const again = c.w.eval(`(() => { const n = people.length; return n; })()`);
  click(btnIn(c, '#udtActs', 'استعادة'));
  await sleep(300);
  ok(c.w.eval('people.length') < again, 'B · الاستعادة ترجع العدد إلى ما كانت عليه النقطة', String(c.w.eval('people.length')));
  ok(c.w.eval(`localStorage.getItem('ft:udtbackup:' + curId) !== null`), 'B · نسخة أمان تُحفظ قبل الاستعادة');
  ok(c.A.canUndo(), 'B · الاستعادة نفسها قابلة للتراجع');
  c.A.undo();
  await sleep(150);
  ok(c.w.eval('people.length') === again, 'B · التراجع بعد الاستعادة يرجع الحالة السابقة لها', String(c.w.eval('people.length')));
  c.dom.window.close();
}

/* ============ ٧) سطر بلا لقطة لا زر استعادة له + سقف 25 نقطة ============ */
{
  const c = await boot();
  c.w.eval("log.push({ t: Date.now(), role: 'super', act: 'تصدير', detail: 'ملف' }); saveL();");
  await sleep(60);
  c.w.eval("openAdmin('logs')");
  await sleep(100);
  const first = c.q('#logList').querySelector('.listItem');
  ok(!first.querySelector('[data-udtpt]'), 'B · سطر السجل القديم بلا لقطة لا زر استعادة له');
  c.w.eval(`
    localStorage.removeItem('ft:snap:' + curId);
    for(let i = 0; i < 30; i++){
      udtMark('نقطة ' + i);
      people.push({ id: 'sp' + i, name: 'ع ' + i });
      addLog('إضافة', 'ع ' + i);
    }
  `);
  await sleep(250);
  const info = c.A.points();
  ok(info.n <= 25, 'B · نقاط الاستعادة لا تزيد عن 25 (تُقلَّم الأقدم)', String(info.n));
  ok(info.bytes <= 1500 * 1024, 'B · حجم النقاط داخل حد 1.5 م.ب', String(info.bytes));
  c.dom.window.close();
}

/* ============ ٨) المحذوفات: حذف/استعادة/حذف نهائي/عدّاد ============ */
{
  const c = await boot();
  const pid = c.w.eval("people.find(p => p.parentId).id");
  c.A.deletePerson(pid);
  await sleep(80);
  click(btnIn(c, '#udtActs', 'نعم'));
  await sleep(200);
  const tr = c.A.trash();
  ok(tr.length === 1 && tr[0].kind === 'person', 'C · الفرد المحذوف في سلة المحذوفات', JSON.stringify(tr));
  ok(c.q('#trashCount').textContent === '1', 'C · عدّاد المحذوفات في تبويب اللوحة', c.q('#trashCount').textContent);
  c.w.eval("openAdmin('trash')");
  await sleep(120);
  ok(c.q('#udtTrashList').innerHTML.indexOf('استعادة') > -1 && c.q('#udtTrashList').innerHTML.indexOf('حذف نهائي') > -1,
    'C · تبويب المحذوفات فيه «استعادة» و«حذف نهائي»');
  ok(noArDigits(c.q('#udtTrashList').textContent), 'C · نصوص المحذوفات بأرقام إنجليزية');
  const n = c.w.eval('people.length');
  c.A.restoreTrash(tr[0].id);
  await sleep(200);
  ok(c.w.eval('people.length') === n + 1, 'C · الاستعادة ترجع الفرد');
  ok(c.A.trash().length === 0, 'C · العنصر يخرج من المحذوفات بعد استعادته');
  /* حذف نهائي */
  c.A.deletePerson(c.w.eval("people.find(p => !p.parentId).id"));
  await sleep(80);
  click(btnIn(c, '#udtActs', 'نعم'));
  await sleep(200);
  const t2 = c.A.trash();
  c.A.purgeTrash(t2[0].id);
  await sleep(80);
  click(btnIn(c, '#udtActs', 'احذف نهائيًا'));
  await sleep(200);
  ok(c.A.trash().length === 0, 'C · «حذف نهائي» يزيل العنصر من المحذوفات نهائيًا');
  /* سطر مكرّر لعنصر موجود في الشجرة لا يُنشئ نسخة ثانية */
  const exist = c.w.eval("people[0].id");
  const nNow = c.w.eval('people.length');
  c.w.eval(`current.trash.push({ id:'tr_dup', kind:'person', deletedAt: Date.now(), item:{ id:${JSON.stringify(exist)}, name:'مكرر' }, links:[] })`);
  ok(c.A.restoreTrash('tr_dup') === true && c.A.trash().length === 0 && c.w.eval('people.length') === nNow,
    'C · استعادة عنصر موجود أصلًا تسحب السطر بلا تكرار', JSON.stringify(c.A.trash()));
  c.dom.window.close();
}

/* ============ ٩) تقليم المحذوفات بعد 30 يومًا عند فتح الشجرة ============ */
{
  const tree = { id: 't_udt_prune', name: 'شجرة اختبار', made: Date.now(), code: 'INF-PRUN', ws: 'tree:inf-prun' };
  const data = {
    people: [{ id: 'p_1', name: 'الأول', gender: 'm', parentId: null }],
    events: [], log: [], settings: {},
    trash: [
      { id: 'old', kind: 'person', deletedAt: Date.now() - 31 * 86400000, item: { id: 'p_old', name: 'قديم' }, links: [] },
      { id: 'new', kind: 'person', deletedAt: Date.now() - 3 * 86400000, item: { id: 'p_new', name: 'جديد' }, links: [] }
    ]
  };
  const c = await boot({
    seed(ls) {
      ls.setItem('ft:trees:v1', JSON.stringify([tree]));
      ls.setItem('ft:tree:t_udt_prune', JSON.stringify(data));
      ls.setItem('ft:current', 't_udt_prune');
    }
  });
  const tr = c.A.trash();
  ok(tr.length === 1 && tr[0].name === 'جديد', 'C · التقليم التلقائي عند فتح الشجرة يزيل ما تجاوز 30 يومًا', JSON.stringify(tr));
  c.dom.window.close();
}

/* ============ ١٠) حذف مناسبة إلى المحذوفات واستعادتها ============ */
{
  const c = await boot();
  const eid = c.w.eval('events[0].id');
  const n = c.w.eval('events.length');
  c.A.deleteEvent(eid);
  await sleep(80);
  click(btnIn(c, '#udtActs', 'نعم'));
  await sleep(200);
  ok(c.w.eval('events.length') === n - 1, 'C · حذف المناسبة ينقص المناسبات');
  ok(c.A.trash()[0].kind === 'event', 'C · المناسبة المحذوفة في المحذوفات بنوع event');
  c.A.restoreTrash(c.A.trash()[0].id);
  await sleep(150);
  ok(c.w.eval('events.length') === n, 'C · استعادة المناسبة ترجعها');
  c.dom.window.close();
}

/* ============ ١١) Ctrl+Z و Ctrl+Shift+Z ============ */
{
  const c = await boot();
  const n = c.w.eval('people.length');
  c.w.eval("$('#fName').value='اختصار'; $('#fParent').value=''; $('#fGender').value='m'; $('#fSave').onclick();");
  await sleep(150);
  const key = (k, shift) => c.w.document.dispatchEvent(new c.w.KeyboardEvent('keydown', { key: k, ctrlKey: true, shiftKey: !!shift, bubbles: true, cancelable: true }));
  key('z', false);
  await sleep(120);
  ok(c.w.eval('people.length') === n, 'A · Ctrl+Z يتراجع');
  key('Z', true);
  await sleep(120);
  ok(c.w.eval('people.length') === n + 1, 'A · Ctrl+Shift+Z يعيد');
  ok(c.errors.length === 0, 'A · لا أخطاء في مسار لوحة المفاتيح', c.errors.join(' | '));
  c.dom.window.close();
}

/* ============ ١٢) الإصدار rev: يتغيّر مع البيانات ويثبت بدونها ============ */
{
  const c = await boot();
  const r1 = c.w.eval('buildPayload().rev');
  const r2 = c.w.eval('buildPayload().rev');
  ok(typeof r1 === 'string' && r1.length > 3, 'D · الحمولة تحمل بصمة إصدار rev', String(r1));
  ok(r1 === r2, 'D · البصمة ثابتة ما دامت البيانات لم تتغيّر');
  c.w.eval("people.push({ id:'rx1', name:'إصدار' }); saveP();");
  await sleep(60);
  ok(c.w.eval('buildPayload().rev') !== r1, 'D · البصمة تتغيّر مع أي تعديل في البيانات');
  ok(c.w.eval("typeof buildPayload().rev === 'string' && !('rev' in (buildPayload().data[curId] || {}))"),
    'D · البصمة في رأس الحمولة لا حقلًا جديدًا في الجداول');
  c.dom.window.close();
}

/* ============ ١٣) اختلاف الإصدار: لا رفع صامت + الخيارات الثلاثة ============ */
{
  const c = await boot({ cloud: true, wait: 500 });
  /* صف سحابي مصنوع داخل الذاكرة: نفس الحمولة + فرد إضافي + إصدار مختلف */
  const remote = JSON.parse(c.w.eval('JSON.stringify(buildPayload())'));
  const tid = c.w.eval('curId');
  remote.data[tid].people.push({ id: 'cloud1', name: 'من الجهاز الثاني', gender: 'm', parentId: null });
  remote.rev = 'rfromotherdevice';
  remote.updatedAt = Date.now() - 60000;
  remote.data[tid].log.push({ t: Date.now() - 60000, role: 'admin', by: 'سارة', act: 'إضافة', detail: 'من الجهاز الثاني' });
  const calls = [];
  sbStub(c.w, { id: 12, payload: remote, created_at: new Date().toISOString() }, calls);
  c.w.eval(`SYNC.dirty = true; SYNC.rev = 'rlocal0001'; saveSync();`);
  const localN = c.w.eval('people.length');
  const p = c.w.eval('cloudPush({ force:true })');
  await sleep(250);
  ok(/نسختان مختلفتان/.test(c.q('#udtTitle').textContent), 'D · اختلاف الإصدار يفتح نافذة «نسختان مختلفتان»', c.q('#udtTitle').textContent);
  ok(c.q('#udtBody').textContent.indexOf('الشجرة تغيّرت من جهاز ثانٍ') > -1, 'D · النافذة تعلن أن الشجرة تغيّرت من جهاز ثانٍ');
  ok(/فردًا/.test(c.q('#udtBody').textContent) && /مناسبة/.test(c.q('#udtBody').textContent), 'D · النافذة تعرض عدد الأفراد والمناسبات');
  ok(c.q('#udtBody').textContent.indexOf('سارة') > -1, 'D · النافذة تعرض آخر تعديل ومنه');
  ok(c.q('#udtActs').querySelectorAll('button').length === 3, 'D · ثلاثة خيارات فقط', String(c.q('#udtActs').querySelectorAll('button').length));
  const wrote = calls.filter(x => x.method !== 'GET').length;
  ok(wrote === 0, 'D · لا رفع (PATCH/POST) عند اختلاف الإصدار', JSON.stringify(calls.map(x => x.method)));
  /* إلغاء: يبقى كل شيء كما هو */
  click(btnIn(c, '#udtActs', 'إلغاء'));
  await sleep(200);
  ok(c.w.eval('people.length') === localN, 'D · «إلغاء» يبقي نسخة الجهاز');
  ok(c.w.eval('SYNC.dirty') === true, 'D · بعد الإلغاء تبقى التعديلات معلّمة كغير مرفوعة');
  ok(calls.filter(x => x.method !== 'GET').length === 0, 'D · «إلغاء» لا يرفع شيئًا');
  c.dom.window.close();
}

/* ============ ١٤) اختيار «نزّل نسخة السحابة» ============ */
{
  const c = await boot({ cloud: true, wait: 500 });
  const remote = JSON.parse(c.w.eval('JSON.stringify(buildPayload())'));
  const tid = c.w.eval('curId');
  remote.data[tid].people.push({ id: 'cloud2', name: 'فرد السحابة', gender: 'f', parentId: null });
  remote.rev = 'rfromotherdevice2';
  const calls = [];
  sbStub(c.w, { id: 12, payload: remote, created_at: new Date().toISOString() }, calls);
  c.w.eval(`SYNC.dirty = true; SYNC.rev = 'rlocal0002'; saveSync();`);
  const localN = c.w.eval('people.length');
  c.w.eval('cloudPush({ force:true })');
  await sleep(250);
  click(btnIn(c, '#udtActs', 'نزّل'));
  await sleep(400);
  ok(c.w.eval('people.length') === localN + 1, 'D · تنزيل نسخة السحابة يطبّق بياناتها', String(c.w.eval('people.length')));
  ok(c.w.eval('SYNC.rev') === 'rfromotherdevice2', 'D · الإصدار المحمّل يُحفظ بعد التنزيل', String(c.w.eval('SYNC.rev')));
  ok(c.w.eval("localStorage.getItem('ft:backup:v1') !== null"), 'D · نسخة أمان تُحفظ قبل تنزيل نسخة الجهاز الثاني');
  c.dom.window.close();
}

/* ============ ١٥) «ارفع نسختي» يحتاج تأكيدًا صارخًا ثم يرفع ============ */
{
  const c = await boot({ cloud: true, wait: 500 });
  const remote = JSON.parse(c.w.eval('JSON.stringify(buildPayload())'));
  remote.rev = 'rfromotherdevice3';
  const calls = [];
  sbStub(c.w, { id: 12, payload: remote, created_at: new Date().toISOString() }, calls);
  c.w.eval(`SYNC.dirty = true; SYNC.rev = 'rlocal0003'; saveSync();`);
  c.w.eval('cloudPush({ force:true })');
  await sleep(250);
  click(btnIn(c, '#udtActs', 'ارفع نسختي'));
  await sleep(200);
  ok(/استبدال تعديلات الطرف الثاني/.test(c.q('#udtTitle').textContent), 'D · «ارفع نسختي» يفتح تأكيدًا صارخًا منفصلًا', c.q('#udtTitle').textContent);
  ok(calls.filter(x => x.method !== 'GET').length === 0, 'D · لا رفع قبل التأكيد الصارخ');
  click(btnIn(c, '#udtActs', 'نعم، ارفع'));
  await sleep(400);
  const writes = calls.filter(x => x.method !== 'GET');
  ok(writes.length === 1 && writes[0].method === 'PATCH', 'D · بعد التأكيد يُرفع مرة واحدة بـ PATCH', JSON.stringify(writes.map(x => x.method)));
  ok(c.w.eval('SYNC.rev') === c.w.eval('buildPayload().rev'), 'D · الإصدار المرفوع يصبح إصدار الجهاز');
  c.dom.window.close();
}

/* ============ ١٦) سطر «آخر تعديل: الاسم · الوقت» ============ */
{
  const c = await boot();
  c.w.eval("$('#fName').value='لمسة أخيرة'; $('#fParent').value=''; $('#fGender').value='m'; $('#fSave').onclick();");
  await sleep(150);
  const txt = c.q('#udtLastEdit').textContent;
  ok(/آخر تعديل/.test(txt), 'D · سطر «آخر تعديل» ظاهر في الشجرة', txt);
  ok(/أيمن|The/.test(txt), 'D · السطر يذكر من عدّل', txt);
  ok(/\d{1,2}:\d{2}/.test(txt) || /\d/.test(txt), 'D · السطر يذكر الوقت');
  ok(noArDigits(txt), 'D · السطر بأرقام إنجليزية', txt);
  c.dom.window.close();
}

/* ============ ١٧) قاعدة الأرقام في كل النصوص الجديدة ============ */
{
  const c = await boot();
  c.A.deletePerson(c.w.eval("people.find(p => p.children === undefined && people.filter(x=>x.parentId===p.id).length).id"));
  await sleep(100);
  const texts = [c.q('#udtBody').textContent, c.q('#udtTitle').textContent, c.q('#udtSub').textContent];
  ok(texts.every(noArDigits), 'الأرقام: نصوص نافذة الحذف إنجليزية 0-9', texts.join(' | '));
  click(btnIn(c, '#udtActs', 'إلغاء'));
  await sleep(100);
  c.w.eval("openAdmin('trash')");
  await sleep(120);
  ok(noArDigits(c.q('#apTrash').textContent), 'الأرقام: تبويب المحذوفات بلا أرقام هندية');
  c.w.eval("openAdmin('logs')");
  await sleep(120);
  ok(noArDigits(c.q('#apLogs').textContent), 'الأرقام: تبويب السجلات بلا أرقام هندية');
  ok(c.errors.length === 0, 'لا أخطاء JS في الجلسة كاملة', c.errors.join(' | '));
  c.dom.window.close();
}

console.log('\n' + pass + ' ناجح · ' + fail + ' فاشل');
process.exit(fail ? 1 : 0);
