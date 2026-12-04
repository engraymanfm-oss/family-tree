/* اختبار jsdom لتدفق: إنشاء حساب بالبريد + كود تحقق ٦ أرقام، وخطوة ما بعد التحقق،
   وبوابة دخول قوقل بخطوة واحدة، وتهيئة زر قوقل مرة واحدة.
   التشغيل (يحتاج jsdom في المشروع أو بجانبه):
     npm i jsdom && node test/signup-flow.mjs
   لا يرسل أي بريد حقيقي: كل نداءات fetch مُستبدلة (stub). */
import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';

const HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('PASS | ' + name); }
  else { fail++; console.log('FAIL | ' + name + (extra ? ' | ' + extra : '')); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* سياق الصفحة: jsdom نظيف لكل حالة، مع استبدال fetch ورسم الـcanvas */
async function boot(opts = {}) {
  const calls = [];
  const errors = [];
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  const dom = new JSDOM(HTML, {
    url: 'http://localhost/' + (opts.search || ''),
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(window) {
      window.addEventListener('error', e => errors.push(String(e.message)));
      window.addEventListener('unhandledrejection', e => errors.push('rejection: ' + String(e.reason)));
      window.fetch = async (url, init) => {
        let body = null;
        try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) {}
        calls.push({ url: String(url), body, method: (init && init.method) || 'GET' });
        const h = opts.fetchHandler;
        if (h) { const r = await h(String(url), body); if (r) return r; }
        return res(200, {});
      };
      /* لا مزامنة سحابية حقيقية في الاختبار */
      window.localStorage.setItem('ft:cloud:v1', JSON.stringify({
        url: 'https://example.supabase.co', key: 'sb_publishable_test', workspace: 'test', enabled: false
      }));
      if (opts.seedAuth) window.localStorage.setItem('ft:auth:v1', JSON.stringify(opts.seedAuth));
      /* canvas غير مدعوم في jsdom: بديل صامت حتى لا يتوقف الرسم */
      const anyObj = new Proxy(function () {}, {
        get: (t, p) => { if (p === 'width') return 10; if (p === 'height') return 10; return anyObj; },
        apply: () => anyObj
      });
      window.HTMLCanvasElement.prototype.getContext = () => anyObj;
      if (opts.gsi) {
        let inits = 0, renders = 0;
        window.__gsi = { get inits() { return inits; }, get renders() { return renders; } };
        window.google = { accounts: { id: {
          initialize() { inits++; },
          renderButton(host) { renders++; const d = window.document.createElement('div'); d.textContent = 'google'; host.appendChild(d); },
          cancel() {}
        } } };
      }
    }
  });
  const w = dom.window;
  await sleep(opts.wait || 250);
  return { dom, w, doc: w.document, calls, errors, $: s => w.document.querySelector(s) };
}

const type = (w, sel, val) => {
  const el = w.document.querySelector(sel);
  el.value = val;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
  return el;
};
const click = (w, sel) => { const el = w.document.querySelector(sel); if (!el) throw new Error('لا يوجد عنصر ' + sel); el.click(); };
const visible = (w, sel) => { const el = w.document.querySelector(sel); return !!el && el.style.display !== 'none' && !el.hidden; };
const sess = w => JSON.parse(w.localStorage.getItem('ft:session:v1') || 'null');

/* ---------- ١) إرسال الكود ثم التحقق ثم إنشاء الحساب ---------- */
{
  const ctx = await boot({ fetchHandler: url => url.includes('/auth/v1/verify') ? ({ ok: true, status: 200, json: async () => ({ user: { email: 'sara@example.com' } }) }) : null });
  const { w } = ctx;
  click(w, '#lgTabUp');
  ok(visible(w, '#lgPaneUp') && !visible(w, '#lgPaneIn'), 'تبويب «حساب جديد» يفتح نموذجه ويخفي الدخول');

  type(w, '#suName', 'سارة');
  type(w, '#suMail', 'sara@example');
  type(w, '#suPass', 'short');
  click(w, '#suSend');
  await sleep(30);
  ok((ctx.$('#lgErr').textContent || '').includes('بريدًا إلكترونيًا صحيحًا'), 'بريد غير صحيح ← رسالة عربية', ctx.$('#lgErr').textContent);

  type(w, '#suMail', 'sara@example.com');
  click(w, '#suSend');
  await sleep(30);
  ok((ctx.$('#lgErr').textContent || '').includes('أحرف على الأقل'), 'كلمة مرور قصيرة ← رسالة عربية');

  type(w, '#suPass', 'secret1234');
  click(w, '#suSend');
  await sleep(200);
  const otp = ctx.calls.find(c => c.url.endsWith('/auth/v1/otp'));
  ok(!!otp, 'نداء الإرسال يذهب إلى /auth/v1/otp');
  ok(otp && otp.body && otp.body.email === 'sara@example.com' && otp.body.create_user === true,
    'جسم الإرسال { email, create_user:true }', otp && JSON.stringify(otp.body));
  ok(otp && /^https:\/\/example\.supabase\.co\/auth\/v1\/otp$/.test(otp.url), 'يستخدم مشروع Supabase المحفوظ (CLOUD)', otp && otp.url);
  ok(visible(w, '#suCodeBox'), 'خانات الكود تظهر بعد الإرسال');
  ok((ctx.$('#suMailMsg').textContent || '').includes('sara@example.com'), 'رسالة «أرسلنا كودًا إلى …» تحمل البريد');
  ok(ctx.$('#suResend').disabled === true, 'عدّاد إعادة الإرسال يمنع الإرسال الفوري');

  ['1', '2', '3', '4', '5', '6'].forEach((d, i) => type(w, '#suD' + (i + 1), d));
  await sleep(150);
  const ver = ctx.calls.find(c => c.url.endsWith('/auth/v1/verify'));
  ok(!!ver && ver.body && ver.body.type === 'email' && ver.body.token === '123456' && ver.body.email === 'sara@example.com',
    'نداء التحقق يُرسل الكود ٦ أرقام مع البريد', ver && JSON.stringify(ver.body));

  const acc = await w.eval("(AUTH.mails && AUTH.mails['sara@example.com']) || null");
  ok(!!acc && !!acc.hash, 'الحساب أُنشئ في نموذج AUTH المحلي مع بصمة كلمة المرور');
  const pwOk = await w.eval("verifyPassword('secret1234', AUTH.mails['sara@example.com'].salt, AUTH.mails['sara@example.com'].hash)");
  const pwBad = await w.eval("verifyPassword('wrongpass', AUTH.mails['sara@example.com'].salt, AUTH.mails['sara@example.com'].hash)");
  ok(pwOk === true && pwBad === false, 'نفس دالة التحقق الحالية تقبل كلمة المرور الصحيحة وترفض الخطأ');
  ok(visible(w, '#suDone') && (ctx.$('#suDoneMail').textContent || '') === 'sara@example.com', 'خطوة ما بعد التحقق تظهر مع البريد الموثّق');

  const code = await w.eval('trees[0].code');
  type(w, '#suTreeCode', code);
  click(w, '#suOpenTree');
  await sleep(200);
  const s = sess(w);
  ok(!!s && s.treeId === (await w.eval('trees[0].id')) && s.role === 'viewer' && s.email === 'sara@example.com',
    'كتابة كود شجرة تفتحها بحساب البريد (مشاهدة) بلا خطوة أخرى', JSON.stringify(s));
  ok(ctx.errors.length === 0, 'لا أخطاء JS في مسار التسجيل', ctx.errors.join(' | '));
}

/* ---------- ٢) فشل ٤٢٩ ونقص الشبكة: رسائل عربية ---------- */
{
  const ctx = await boot({ fetchHandler: url => url.endsWith('/auth/v1/otp') ? { ok: false, status: 429, json: async () => ({ error_code: 'over_email_send_rate_limit' }) } : null });
  const { w } = ctx;
  click(w, '#lgTabUp');
  type(w, '#suName', 'خالد');
  type(w, '#suMail', 'khaled@example.com');
  type(w, '#suPass', 'secret1234');
  click(w, '#suSend');
  await sleep(150);
  ok((ctx.$('#lgErr').textContent || '').includes('جرّب بعد دقيقة'), '٤٢٩ ← «جرّب بعد دقيقة»', ctx.$('#lgErr').textContent);
  ok(!visible(w, '#suCodeBox'), 'لا تظهر خانات كود عند فشل الإرسال');
  ok(!/[A-Za-z]{4,}/.test(ctx.$('#lgErr').textContent || ''), 'لا نصوص إنجليزية خام في رسالة الخطأ');
}
{
  const ctx = await boot({ fetchHandler: () => { throw new Error('offline'); } });
  const { w } = ctx;
  click(w, '#lgTabUp');
  type(w, '#suName', 'خالد');
  type(w, '#suMail', 'khaled@example.com');
  type(w, '#suPass', 'secret1234');
  click(w, '#suSend');
  await sleep(150);
  ok((ctx.$('#lgErr').textContent || '').includes('تعذّر الاتصال'), 'انقطاع الشبكة ← رسالة محاولة أخرى');
}

/* ---------- ٣) بريد مسجّل مسبقًا ← تحويل لتسجيل الدخول ---------- */
{
  const salt = 'aabbccddeeff';
  const ctx = await boot({
    seedAuth: { owner: null, mails: { 'mona@example.com': { name: 'منى', salt, hash: 'fnv:1234abcd', setAt: 1, at: 1 } } }
  });
  const { w } = ctx;
  click(w, '#lgTabUp');
  type(w, '#suName', 'منى');
  type(w, '#suMail', 'mona@example.com');
  type(w, '#suPass', 'secret1234');
  click(w, '#suSend');
  await sleep(100);
  ok((ctx.$('#lgErr').textContent || '').includes('هذا البريد مسجّل'), 'بريد مسجّل ← رسالة عربية واضحة', ctx.$('#lgErr').textContent);
  ok(visible(w, '#lgPaneIn') && !visible(w, '#lgPaneUp'), 'تحويل تلقائي إلى تبويب تسجيل الدخول');
  ok(ctx.$('#lgName').value === 'mona@example.com', 'يُعبّأ حقل الدخول بالبريد');
  ok(!ctx.calls.some(c => c.url.endsWith('/auth/v1/otp')), 'لا يُرسل كود لبريد مسجّل');
}

/* ---------- ٤) بوابة قوقل: فتح الشجرة بخطوة واحدة ---------- */
{
  const ctx = await boot({});
  const { w } = ctx;
  await w.eval("lastGoogle = { email:'new.person@example.com', name:'شخص جديد' }; showGoogleGate(lastGoogle);");
  ok(visible(w, '#lgGBox'), 'بوابة قوقل تظهر للبريد بلا مطابقة');
  const msg = ctx.$('#lgGMsg').textContent || '';
  ok(msg.includes('افتح الشجرة بالكود') && !msg.includes('مرة ثانية'), 'نص البوابة خطوة تالية لا خطأ ولا طلب ضغط ثانٍ', msg);
  ok(!!ctx.$('#lgGGo'), 'زر «افتح الشجرة بالكود» موجود');

  click(w, '#lgGGo');
  await sleep(60);
  ok((ctx.$('#lgErr').textContent || '').includes('كود الشجرة'), 'بلا كود: توجيه واضح بدون رسالة خطأ حمراء مبهمة', ctx.$('#lgErr').textContent);

  const code = await w.eval('trees[0].code');
  type(w, '#lgCode', code);
  click(w, '#lgGGo');
  await sleep(250);
  const s = sess(w);
  ok(!!s && s.email === 'new.person@example.com' && s.role === 'viewer' && s.treeId === (await w.eval('trees[0].id')),
    'ضغطة واحدة بعد كتابة الكود تفتح الشجرة بلا دورة قوقل ثانية', JSON.stringify(s));
  ok(!ctx.calls.some(c => c.url.includes('tokeninfo')), 'لم تُعد دورة قوقل (لا تحقق رمز جديد)');
}

/* ---------- ٥) تهيئة زر قوقل مرة واحدة ---------- */
{
  const ctx = await boot({ gsi: true });
  const { w } = ctx;
  const i0 = w.__gsi.inits, r0 = w.__gsi.renders;
  ok(i0 === 1 && r0 === 1, 'التهيئة تحدث مرة واحدة عند التحميل', i0 + '/' + r0);
  await w.eval('initGoogleLogin(); initGoogleLogin(); initGoogleLogin();');
  await sleep(150);
  ok(w.__gsi.inits === i0 && w.__gsi.renders === r0, 'إعادة فتح الشاشة أو ضغط الزر لا تعيد التهيئة والرسم', w.__gsi.inits + '/' + w.__gsi.renders);
  ok(ctx.$('#lgGbtn').childElementCount === 1, 'الزر الرسمي مرسوم مرة واحدة في #lgGbtn');
  /* تغيير Client ID من الإعدادات يجب أن يعيد التهيئة مرة واحدة */
  await w.eval("CFG.gClientId = '999-test.apps.googleusercontent.com'; initGoogleLogin();");
  await sleep(150);
  ok(w.__gsi.inits === i0 + 1 && w.__gsi.renders === r0 + 1, 'تغيير الـClient ID يعيد التهيئة مرة واحدة', w.__gsi.inits + '/' + w.__gsi.renders);
}

/* ---------- ٦) وصول رابط تحقق بدل الكود ---------- */
{
  const ctx = await boot({
    search: '?token_hash=abc123&type=email',
    fetchHandler: url => url.includes('/auth/v1/verify') ? { ok: true, status: 200, json: async () => ({ user: { email: 'link@example.com' } }) } : null
  });
  const { w } = ctx;
  await sleep(250);
  const ver = ctx.calls.find(c => c.url.endsWith('/auth/v1/verify'));
  ok(!!ver && ver.body && ver.body.token_hash === 'abc123' && ver.body.type === 'email',
    'الرابط يُكمل التحقق بـ token_hash تلقائيًا', ver && JSON.stringify(ver.body));
  ok(ctx.$('#suMail').value === 'link@example.com' && ctx.$('#suMail').disabled === true,
    'البريد من الرابط يظهر موثّقًا ومقفلًا');
  ok((ctx.$('#suSend').textContent || '').includes('أنشئ حسابي'), 'الزر يدعو لإتمام الحساب');

  type(w, '#suName', 'لينك');
  type(w, '#suPass', 'secret1234');
  click(w, '#suSend');
  await sleep(200);
  ok(!!(await w.eval("AUTH.mails['link@example.com'] || null")), 'إتمام الحساب بعد الرابط بلا كود جديد');
  ok(!ctx.calls.some(c => c.url.endsWith('/auth/v1/otp')), 'لم يُطلب كود جديد بعد الرابط');
  ok(visible(w, '#suDone'), 'خطوة الشجرة تظهر بعد إتمام الحساب');
}

/* ---------- ٧) الدخول لاحقًا بحساب البريد في تبويب الدخول ---------- */
{
  const ctx = await boot({});
  const { w } = ctx;
  w.eval("(async () => { const s = randomSalt(); AUTH.mails = { 'mona@example.com': { name:'منى', salt:s, hash: await hashPassword('secret1234', s), setAt: Date.now(), at: Date.now() } }; saveAuth(); })()");
  await sleep(300);
  type(w, '#lgName', 'mona@example.com');
  type(w, '#lgPass', 'wrongpass');
  click(w, '#lgGo');
  await sleep(400);
  ok((ctx.$('#lgErr').textContent || '').includes('غير صحيحة'), 'كلمة مرور خطأ لحساب البريد ← رفض برسالة عربية', ctx.$('#lgErr').textContent);

  type(w, '#lgPass', 'secret1234');
  click(w, '#lgGo');
  await sleep(500);
  const s = sess(w);
  ok(!!s && s.email === 'mona@example.com', 'البريد + كلمة المرور يدخلان الحساب المنشأ بالبريد', JSON.stringify(s));
  ok(!visible(w, '#authScr') || ctx.$('#authScr').getAttribute('aria-hidden') === 'true', 'شاشة الدخول تُغلق بعد الدخول الناجح');
}

/* ---------- ٨) رابط تحقق بصيغة الرمز (#access_token) ---------- */
{
  const ctx = await boot({
    search: '#access_token=tok123&type=magiclink',
    fetchHandler: url => url.endsWith('/auth/v1/user') ? { ok: true, status: 200, json: async () => ({ email: 'hash@example.com' }) } : null
  });
  const { w } = ctx;
  await sleep(300);
  const call = ctx.calls.find(c => c.url.endsWith('/auth/v1/user'));
  ok(!!call, 'الرمز في العنوان يُتحقق منه عند Supabase (/auth/v1/user)');
  ok(ctx.$('#suMail').value === 'hash@example.com' && ctx.$('#suMail').disabled === true, 'بريد الرابط يظهر موثّقًا في نموذج الحساب');
  ok(location_check(w), 'رمز التحقق يُمسح من شريط العنوان');
}
function location_check(w){ try{ return !(w.location.hash || '').includes('access_token'); }catch(e){ return false; } }

console.log('\n' + pass + ' ناجح · ' + fail + ' فاشل');
process.exit(fail ? 1 : 0);
