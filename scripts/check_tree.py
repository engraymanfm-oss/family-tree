#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Infinity Family — فحوصات الشجرة.

يتحقق من:
  · index.html: علاماته الأساسية، توازن <script>، تكرار الـid، الملفات المحلية المُشار إليها.
  · كل صفحات test/: تُفتح، فيها <title>، وسكربتاتها تُفحص صياغتها بـ node --check.
  · كل ملفات .mjs في test/ تُفحص صياغتها.
  · اتصال Supabase المعلن في الصفحة مذكور بصيغته الصحيحة.

يخرج 0 إن كان كل شيء سليمًا، و1 مع قائمة الأخطاء.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "index.html"
TESTS = ROOT / "test"
SUPABASE_HOST = "gyufbddujnllmmahysdz.supabase.co"
SUPABASE_TABLE = "family_workspaces"

ok: list[str] = []
fails: list[str] = []
SCRIPT_RE = re.compile(r"<script([^>]*)>([\s\S]*?)</script>", re.I)


def node() -> str | None:
    return shutil.which("node") or shutil.which("nodejs")


def inline_scripts(html: str) -> list[str]:
    out = []
    for m in SCRIPT_RE.finditer(html):
        attrs, body = m.group(1), m.group(2)
        if "src" in attrs or not body.strip():
            continue
        if "module" in attrs or re.match(r"\s*(import|export)\s", body):
            continue
        out.append(body)
    return out


def check_js(blocks: list[str], label: str) -> None:
    exe = node()
    if not exe:
        ok.append(f"{label}: {len(blocks)} سكربتًا (node غير مثبت محليًا — الفحص في الوركفلو)")
        return
    bad = 0
    with tempfile.TemporaryDirectory() as tmp:
        for i, src in enumerate(blocks, 1):
            # ملفات الوحدات (import/export) تُفحص بامتداد .mjs وإلا عدّها node وحدة CommonJS
            ext = "mjs" if re.search(r"^\s*(import|export)\s", src, re.M) else "js"
            f = Path(tmp) / f"b{i}.{ext}"
            f.write_text(src, encoding="utf-8")
            r = subprocess.run([exe, "--check", str(f)], capture_output=True, text=True)
            if r.returncode != 0:
                bad += 1
                first = (r.stderr or "").strip().splitlines()[:2]
                fails.append(f"{label}: سكربت {i} فيه خطأ JS — {' / '.join(first)}")
    if not bad:
        ok.append(f"{label}: {len(blocks)} سكربتًا سليم الصياغة")


def check_refs(path: Path, html: str) -> None:
    refs = {u for u in re.findall(r'(?:src|href)\s*=\s*"([^"#?]+)"', html)
            if not re.match(r"^(https?:|mailto:|tel:|data:|javascript:|//)", u, re.I)
            and not re.search(r"[\s'\"`$+{}()]", u)}
    for u in refs:
        p = (path.parent / u.replace("./", "", 1)).resolve()
        if not p.exists():
            fails.append(f"{path.relative_to(ROOT)}: ملف مُشار إليه غير موجود — {u}")
    ok.append(f"{path.relative_to(ROOT)}: {len(refs)} ملفًا محليًا")


def dup_ids(html: str) -> list[str]:
    ids = [i for i in re.findall(r'\bid\s*=\s*"([^"]+)"', html)
           if not re.search(r"[\s'\"`$+{}()]", i)]   # تجاهل معرّفات القوالب داخل JS
    seen, dups = set(), set()
    for i in ids:
        (dups if i in seen else seen).add(i)
    return sorted(dups)


DIGITS_AR = re.compile("[\u0660-\u0669\u06F0-\u06F9]")


def check_western_digits(path: Path, html: str) -> None:
    """قاعدة الأرقام في المنصة: كل رقم يُكتب 0-9 (إنجليزي) ولا تُستخدم الأرقام العربية
    الهندية (٠-٩) ولا الفارسية (۰-۹) في أي نص أو نطق أو تاريخ."""
    hits = [i for i, line in enumerate(html.splitlines(), 1) if DIGITS_AR.search(line)]
    if hits:
        fails.append(f"{path.relative_to(ROOT)}: أرقام هندية/فارسية في الأسطر {hits[:10]} — الأرقام إنجليزية دائمًا")
    else:
        ok.append(f"{path.relative_to(ROOT)}: كل الأرقام إنجليزية 0-9")


def main() -> int:
    if not INDEX.exists():
        print("!! index.html غير موجود", file=sys.stderr)
        return 1
    html = INDEX.read_text(encoding="utf-8")
    if len(html) < 100_000:
        fails.append(f"index.html صغير بشكل غير متوقع ({len(html)} حرفًا)")
    for marker in ('dir="rtl"', "<title>", SUPABASE_HOST, SUPABASE_TABLE, "localStorage"):
        if marker not in html:
            fails.append(f"index.html: علامة أساسية غائبة — {marker}")
    if html.count("<script") != html.count("</script>"):
        fails.append("index.html: عدد <script> لا يساوي </script>")
    check_refs(INDEX, html)
    check_western_digits(INDEX, html)
    check_js(inline_scripts(html), "index.html")
    dups = dup_ids(html)
    if dups:
        fails.append(f"index.html: معرّفات مكررة ({len(dups)}) — {dups[:8]}")
    else:
        ok.append("index.html: لا معرّفات مكررة")

    if not TESTS.is_dir():
        fails.append("مجلد test/ غير موجود")
    else:
        pages = sorted(TESTS.glob("*.html"))
        mods = sorted(TESTS.glob("*.mjs")) + sorted(TESTS.glob("*.js"))
        for p in pages:
            t = p.read_text(encoding="utf-8")
            if "<title>" not in t:
                fails.append(f"test/{p.name}: بلا <title>")
            if t.count("<script") != t.count("</script>"):
                fails.append(f"test/{p.name}: عدد <script> لا يساوي </script>")
            check_js(inline_scripts(t), f"test/{p.name}")
        check_js([p.read_text(encoding="utf-8") for p in mods], "test/*.mjs")
        ok.append(f"test/: {len(pages)} صفحة و{len(mods)} ملف وحدات")

    print("\n".join("   ✓ " + s for s in ok))
    if fails:
        print("\n".join("   ✗ " + s for s in fails), file=sys.stderr)
        print(json.dumps({"result": "fail", "fails": fails[:20]}, ensure_ascii=False))
        return 1
    print("   ✓ الشجرة سليمة: الصفحة والاختبارات بلا أخطاء")
    print(json.dumps({"result": "pass", "pages": len(list((TESTS).glob("*.html")))}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
