from __future__ import annotations

import asyncio
import base64
import html
import logging
import subprocess
from functools import lru_cache
from pathlib import Path
from typing import Any

import weasyprint

logger = logging.getLogger("tafsir.cards")
logging.getLogger("fontTools").setLevel(logging.WARNING)
logging.getLogger("weasyprint").setLevel(logging.WARNING)

CARD_WIDTH = 1080
CARD_HEIGHT = 1350

ASSETS_DIR = Path(__file__).resolve().parent / "assets"
LOGO_PATH = ASSETS_DIR / "tafsir-logo.png"


@lru_cache(maxsize=1)
def _logo_data_uri() -> str:
    if not LOGO_PATH.exists():
        return ""
    b64 = base64.b64encode(LOGO_PATH.read_bytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _esc(text: str) -> str:
    return html.escape(str(text or "").strip(), quote=False)


def _trim_text(text: str, max_chars: int) -> str:
    clean = " ".join(str(text or "").split()).strip()
    if len(clean) <= max_chars:
        return clean
    cut = clean[:max_chars].rsplit(" ", 1)[0].rstrip("،.,؛:")
    return (cut or clean[:max_chars]).strip() + "…"


def _verse_typography(verse_len: int, compact: bool = False) -> tuple[int, float]:
    """Return (font_size_px, line_height) scaled cleanly for Uthmani diacritics."""
    if compact:
        if verse_len <= 60:
            return 44, 2.02
        if verse_len <= 130:
            return 34, 2.0
        if verse_len <= 230:
            return 27, 1.96
        if verse_len <= 350:
            return 22, 1.92
        return 19, 1.86

    if verse_len <= 80:
        return 48, 2.05
    if verse_len <= 160:
        return 40, 2.02
    if verse_len <= 300:
        return 34, 2.0
    if verse_len <= 440:
        return 28, 1.95
    return 24, 1.88


def _base_css() -> str:
    return f"""
@page {{
  size: {CARD_WIDTH}px {CARD_HEIGHT}px;
  margin: 0;
}}
* {{
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}}
html, body {{
  width: {CARD_WIDTH}px;
  height: {CARD_HEIGHT}px;
  overflow: hidden;
  direction: rtl;
  font-family: 'Noto Sans Arabic', 'Amiri', sans-serif;
  color: #f6f2ff;
  background: #0d061c;
}}
.canvas {{
  position: relative;
  width: {CARD_WIDTH}px;
  height: {CARD_HEIGHT}px;
  padding: 54px 62px 46px 62px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background:
    radial-gradient(circle at 82% 14%, rgba(139, 92, 246, 0.22) 0%, rgba(139, 92, 246, 0.0) 52%),
    radial-gradient(circle at 18% 82%, rgba(99, 102, 241, 0.16) 0%, rgba(99, 102, 241, 0.0) 54%),
    linear-gradient(168deg, #16092f 0%, #1b0d38 48%, #0b0618 100%);
}}
.frame-border {{
  position: absolute;
  top: 22px;
  right: 22px;
  bottom: 22px;
  left: 22px;
  border-radius: 34px;
  border: 1.5px solid rgba(216, 180, 254, 0.18);
}}
.stars {{
  position: absolute;
  top: 0;
  left: 0;
  width: {CARD_WIDTH}px;
  height: {CARD_HEIGHT}px;
}}
.header {{
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}}
.brand {{
  display: flex;
  align-items: center;
  gap: 18px;
  flex-shrink: 0;
}}
.logo-box {{
  width: 74px;
  height: 74px;
  border-radius: 20px;
  overflow: hidden;
  border: 1.5px solid rgba(233, 213, 255, 0.34);
  flex-shrink: 0;
}}
.logo-box img {{
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}}
.brand-title {{
  font-size: 31px;
  font-weight: 800;
  color: #ffffff;
  line-height: 1.28;
  white-space: nowrap;
}}
.brand-sub {{
  font-size: 16px;
  font-weight: 500;
  color: rgba(233, 213, 255, 0.72);
  margin-top: 2px;
  white-space: nowrap;
}}
.pills-col {{
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
}}
.pill {{
  display: inline-block;
  padding: 10px 22px;
  border-radius: 999px;
  font-size: 19px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(216, 180, 254, 0.28);
  color: #f5ecff;
  white-space: nowrap;
}}
.pill-reciter {{
  padding: 7px 18px;
  font-size: 17px;
  font-weight: 600;
  background: rgba(167, 139, 250, 0.14);
  border: 1px solid rgba(196, 181, 253, 0.32);
  color: #e9d5ff;
}}
.ornament {{
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin: 6px 0;
}}
.ornament-line {{
  height: 1.5px;
  width: 170px;
  background: linear-gradient(90deg, rgba(216,180,254,0) 0%, rgba(216,180,254,0.48) 50%, rgba(216,180,254,0) 100%);
}}
.ornament-dot {{
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #e9d5ff;
}}
.verse-wrap {{
  position: relative;
  z-index: 2;
  text-align: center;
  padding: 18px 12px;
}}
.verse-text {{
  font-family: 'Amiri', 'Amiri Quran', serif;
  color: #fffdf8;
  text-align: center;
  word-spacing: 2px;
}}
.glass-card {{
  position: relative;
  z-index: 2;
  background: rgba(255, 255, 255, 0.055);
  border: 1.5px solid rgba(216, 180, 254, 0.22);
  border-radius: 28px;
  padding: 28px 36px;
  text-align: right;
}}
.card-label {{
  font-size: 21px;
  font-weight: 800;
  color: #d8b4fe;
  margin-bottom: 14px;
  text-align: right;
}}
.label-dot {{
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: #c084fc;
  margin-left: 10px;
  vertical-align: middle;
}}
.card-body {{
  font-size: 23px;
  font-weight: 500;
  line-height: 1.84;
  color: rgba(248, 245, 255, 0.94);
  text-align: right;
}}
.footer {{
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 14px;
  border-top: 1px solid rgba(216, 180, 254, 0.14);
  font-size: 19px;
  font-weight: 600;
  color: rgba(233, 213, 255, 0.68);
}}
.footer-handle {{
  direction: ltr;
  unicode-bidi: isolate;
  font-family: 'Noto Sans Arabic', sans-serif;
  letter-spacing: 0.4px;
  color: rgba(233, 213, 255, 0.88);
}}
/* Mizan-specific styles */
.verdict-pill {{
  display: inline-block;
  padding: 11px 24px;
  border-radius: 999px;
  font-size: 20px;
  font-weight: 800;
  white-space: nowrap;
  flex-shrink: 0;
}}
.verdict-dot {{
  display: inline-block;
  width: 11px;
  height: 11px;
  border-radius: 999px;
  margin-left: 10px;
  vertical-align: middle;
}}
.verdict-valid {{
  background: rgba(16, 185, 129, 0.18);
  border: 1.5px solid rgba(52, 211, 153, 0.54);
  color: #6ee7b7;
}}
.verdict-valid .verdict-dot {{ background: #34d399; }}
.verdict-incomplete {{
  background: rgba(245, 158, 11, 0.18);
  border: 1.5px solid rgba(251, 191, 36, 0.54);
  color: #fcd34d;
}}
.verdict-incomplete .verdict-dot {{ background: #fbbf24; }}
.verdict-invalid {{
  background: rgba(239, 68, 68, 0.18);
  border: 1.5px solid rgba(248, 113, 113, 0.54);
  color: #fca5a5;
}}
.verdict-invalid .verdict-dot {{ background: #f87171; }}
.claim-card {{
  position: relative;
  z-index: 2;
  background: rgba(255, 255, 255, 0.048);
  border: 1.5px solid rgba(255, 255, 255, 0.14);
  border-right-width: 6px;
  border-radius: 24px;
  padding: 24px 32px;
  text-align: right;
}}
.claim-valid {{ border-right-color: #34d399; }}
.claim-incomplete {{ border-right-color: #fbbf24; }}
.claim-invalid {{ border-right-color: #f87171; }}
.claim-title {{
  font-size: 18px;
  font-weight: 700;
  color: rgba(233, 213, 255, 0.74);
  margin-bottom: 10px;
}}
.claim-quote {{
  font-size: 22px;
  font-weight: 600;
  line-height: 1.72;
  color: #ffffff;
}}
.mizan-verse-box {{
  position: relative;
  z-index: 2;
  text-align: center;
  padding: 12px 16px;
}}
.mizan-ref-pill {{
  display: inline-block;
  padding: 7px 20px;
  border-radius: 999px;
  font-size: 18px;
  font-weight: 700;
  background: rgba(167, 139, 250, 0.14);
  border: 1px solid rgba(216, 180, 254, 0.28);
  color: #e9d5ff;
  margin-bottom: 14px;
}}
.source-tag {{
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid rgba(216, 180, 254, 0.16);
  font-size: 18px;
  font-weight: 700;
  color: #c4b5fd;
  text-align: right;
}}
"""


_STARS_SVG = """
<svg class="stars" viewBox="0 0 1080 1350" xmlns="http://www.w3.org/2000/svg">
  <circle cx="120" cy="180" r="1.8" fill="#e9d5ff" opacity="0.45"/>
  <circle cx="260" cy="95" r="1.2" fill="#ffffff" opacity="0.35"/>
  <circle cx="890" cy="140" r="2.0" fill="#c4b5fd" opacity="0.5"/>
  <circle cx="960" cy="310" r="1.4" fill="#ffffff" opacity="0.3"/>
  <circle cx="85" cy="520" r="1.5" fill="#d8b4fe" opacity="0.35"/>
  <circle cx="990" cy="640" r="1.8" fill="#e9d5ff" opacity="0.4"/>
  <circle cx="150" cy="980" r="1.3" fill="#ffffff" opacity="0.28"/>
  <circle cx="920" cy="1120" r="1.6" fill="#c4b5fd" opacity="0.35"/>
</svg>
"""


def _verdict_meta(verdict: str) -> tuple[str, str, str]:
    """Return (css_class, claim_accent_class, label)."""
    if verdict == "valid":
        return "verdict-valid", "claim-valid", "صحيح وموثّق"
    if verdict == "incomplete":
        return "verdict-incomplete", "claim-incomplete", "غير دقيق أو ناقص"
    return "verdict-invalid", "claim-invalid", "خطأ"


def _html_to_png_sync(html_str: str) -> bytes:
    pdf_bytes = weasyprint.HTML(string=html_str).write_pdf()
    proc = subprocess.run(
        ["pdftoppm", "-png", "-r", "96", "-singlefile"],
        input=pdf_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=20,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout.startswith(b"\x89PNG"):
        err = proc.stderr.decode("utf-8", "ignore")[:300]
        raise RuntimeError(f"pdftoppm failed (code={proc.returncode}): {err}")
    return proc.stdout


def build_tafsir_card_html(
    *,
    ref_label: str,
    uthmani_text: str,
    tafsir_source: str,
    tafsir_text: str,
    reciter_name: str = "",
) -> str:
    logo_uri = _logo_data_uri()
    logo_img = f'<img src="{logo_uri}" alt="تفسّر" />' if logo_uri else ""

    verse_clean = str(uthmani_text or "").strip()
    v_size, v_lh = _verse_typography(len(verse_clean), compact=False)

    # Scale tafsir excerpt budget based on verse length so card never overflows
    if len(verse_clean) <= 120:
        max_tafsir = 460
    elif len(verse_clean) <= 300:
        max_tafsir = 400
    elif len(verse_clean) <= 420:
        max_tafsir = 300
    else:
        max_tafsir = 220

    tafsir_excerpt = _trim_text(tafsir_text, max_tafsir)
    reciter_html = ""
    if reciter_name.strip():
        reciter_html = f'<div class="pill pill-reciter">القارئ: {_esc(reciter_name)}</div>'

    return f"""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>{_base_css()}</style>
</head>
<body>
  <div class="canvas">
    <div class="frame-border"></div>
    {_STARS_SVG}

    <div class="header">
      <div class="brand">
        <div class="logo-box">{logo_img}</div>
        <div>
          <div class="brand-title">تَـفَـسَّـر</div>
          <div class="brand-sub">التفسير الموثّق للقرآن الكريم</div>
        </div>
      </div>
      <div class="pills-col">
        <div class="pill">{_esc(ref_label)}</div>
        {reciter_html}
      </div>
    </div>

    <div>
      <div class="ornament">
        <div class="ornament-line"></div>
        <div class="ornament-dot"></div>
        <div class="ornament-line"></div>
      </div>
      <div class="verse-wrap">
        <div class="verse-text" style="font-size:{v_size}px; line-height:{v_lh};">
          ﴿{_esc(verse_clean)}﴾
        </div>
      </div>
      <div class="ornament">
        <div class="ornament-line"></div>
        <div class="ornament-dot"></div>
        <div class="ornament-line"></div>
      </div>
    </div>

    <div class="glass-card">
      <div class="card-label"><span class="label-dot"></span>{_esc(tafsir_source or "التفسير الميسر")}</div>
      <div class="card-body">{_esc(tafsir_excerpt)}</div>
    </div>

    <div class="footer">
      <span>تَـفَـسَّـر</span>
      <span class="footer-handle">@Tafasar_bot</span>
    </div>
  </div>
</body>
</html>
"""


def build_mizan_card_html(
    *,
    claim_text: str,
    verdict: str,
    explanation: str,
    cited_source: str,
    ref_label: str = "",
    uthmani_text: str = "",
    missing_part: str = "",
) -> str:
    logo_uri = _logo_data_uri()
    logo_img = f'<img src="{logo_uri}" alt="تفسّر" />' if logo_uri else ""
    v_cls, c_cls, v_label = _verdict_meta(verdict)

    claim_short = _trim_text(claim_text, 175)
    verse_clean = str(uthmani_text or "").strip()

    verse_section = ""
    if verse_clean:
        v_size, v_lh = _verse_typography(len(verse_clean), compact=True)
        ref_html = f'<div class="mizan-ref-pill">{_esc(ref_label)}</div>' if ref_label else ""
        verse_section = f"""
    <div class="mizan-verse-box">
      {ref_html}
      <div class="verse-text" style="font-size:{v_size}px; line-height:{v_lh};">
        ﴿{_esc(verse_clean)}﴾
      </div>
    </div>"""
        exp_budget = 260 if len(verse_clean) > 160 else 340
    else:
        exp_budget = 460

    combined_exp = str(explanation or "").strip()
    if missing_part and len(combined_exp) < exp_budget - 60:
        combined_exp = f"{combined_exp} — ما ينقص الكلام: {missing_part.strip()}"
    exp_short = _trim_text(combined_exp, exp_budget)

    return f"""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>{_base_css()}</style>
</head>
<body>
  <div class="canvas">
    <div class="frame-border"></div>
    {_STARS_SVG}

    <div class="header">
      <div class="brand">
        <div class="logo-box">{logo_img}</div>
        <div>
          <div class="brand-title">الميزان · تَـفَـسَّـر</div>
          <div class="brand-sub">التحقق من التفاسير المنتشرة</div>
        </div>
      </div>
      <div class="verdict-pill {v_cls}"><span class="verdict-dot"></span>{v_label}</div>
    </div>

    <div class="claim-card {c_cls}">
      <div class="claim-title">كلام الشخص / الادّعاء</div>
      <div class="claim-quote">«{_esc(claim_short)}»</div>
    </div>
    {verse_section}

    <div class="glass-card">
      <div class="card-label"><span class="label-dot"></span>التفسير الصحيح</div>
      <div class="card-body">{_esc(exp_short)}</div>
      <div class="source-tag">المصدر المعتمد: {_esc(cited_source or "التفسير الميسر")}</div>
    </div>

    <div class="footer">
      <span>الميزان &nbsp;•&nbsp; تَـفَـسَّـر</span>
      <span class="footer-handle">@Tafasar_bot</span>
    </div>
  </div>
</body>
</html>
"""


def render_tafsir_card_png(
    *,
    ref_label: str,
    uthmani_text: str,
    tafsir_source: str,
    tafsir_text: str,
    reciter_name: str = "",
) -> bytes:
    html_str = build_tafsir_card_html(
        ref_label=ref_label,
        uthmani_text=uthmani_text,
        tafsir_source=tafsir_source,
        tafsir_text=tafsir_text,
        reciter_name=reciter_name,
    )
    return _html_to_png_sync(html_str)


def render_mizan_card_png(
    *,
    claim_text: str,
    verdict: str,
    explanation: str,
    cited_source: str,
    ref_label: str = "",
    uthmani_text: str = "",
    missing_part: str = "",
) -> bytes:
    html_str = build_mizan_card_html(
        claim_text=claim_text,
        verdict=verdict,
        explanation=explanation,
        cited_source=cited_source,
        ref_label=ref_label,
        uthmani_text=uthmani_text,
        missing_part=missing_part,
    )
    return _html_to_png_sync(html_str)


async def generate_tafsir_card_png(**kwargs: Any) -> bytes:
    return await asyncio.to_thread(render_tafsir_card_png, **kwargs)


async def generate_mizan_card_png(**kwargs: Any) -> bytes:
    return await asyncio.to_thread(render_mizan_card_png, **kwargs)
