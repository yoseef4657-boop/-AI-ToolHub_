#!/usr/bin/env python3
"""
Add Cat AI — Standalone Image Studio Server (Zero dependencies, Termux ready).
Reads GEMINI_API_KEY from environment or local .env file and proxies /api/ai/image-studio.
"""
import base64
import json
import os
import re
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def load_dotenv():
    env_path = os.path.join(BASE_DIR, ".env")
    if not os.path.isfile(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


STYLE_PROMPTS = {
    "auto": "",
    "realistic": "photorealistic cinematic lighting, rich depth, realistic proportions",
    "anime": "clean Japanese anime illustration, crisp lineart, cel shading",
    "sakura": "Japanese anime sakura atmosphere, floating pink cherry blossom petals, soft rim lighting",
    "studio3d": "clean 3D studio render look, soft rim lights, smooth shading",
    "cyberpunk": "moody neon night atmosphere, sharp highlights, dark background",
    "logo": "minimalist vector brand mark logo, geometric symmetry, crisp contrast",
    "poster": "editorial graphic poster layout, strong typography balance, bold shapes",
    "sketch": "clean ink sketch digital art, expressive lines, subtle shading",
}


def aspect_dims(ratio: str):
    if ratio in ("16:9", "4:3"):
        return 960, 540, "16:9"
    if ratio in ("9:16", "3:4"):
        return 540, 960, "9:16"
    return 800, 800, "1:1"


def sanitize_svg(raw: str, w: int, h: int):
    text = raw.strip()
    text = re.sub(r"^```(?:svg|xml|html)?\s*", "", text, flags=re.I)
    text = re.sub(r"```\s*$", "", text).strip()
    m = re.search(r"<svg\b[\s\S]*?</svg>", text, flags=re.I)
    if not m:
        return None
    svg = m.group(0)
    svg = re.sub(r"<script\b[\s\S]*?</script>", "", svg, flags=re.I)
    svg = re.sub(r"\son[a-z]+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", svg, flags=re.I)
    svg = re.sub(r"javascript:", "", svg, flags=re.I)
    if "xmlns=" not in svg:
        svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
    if "viewBox=" not in svg:
        svg = svg.replace("<svg", f'<svg viewBox="0 0 {w} {h}"', 1)
    return svg


def call_gemini_svg(prompt: str, style: str, aspect: str, source_image):
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("يرجى ضبط GEMINI_API_KEY في ملف .env أو عبر export قبل تشغيل الخادم.")

    model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    w, h, norm_aspect = aspect_dims(aspect)
    style_hint = STYLE_PROMPTS.get(style, "")
    full_prompt = f"{prompt}\nStyle: {style_hint}" if style_hint else prompt

    system_text = (
        f'أنت محرك تصميم ورسم SVG فني احترافي داخل منصة "Add كات اي اي".\n'
        f'أنتج لوحة SVG غنية ومتقنة بأبعاد viewBox="0 0 {w} {h}" بدون أي Markdown.\n'
        "التزم بهذا الشكل بالضبط:\n"
        "TITLE: عنوان عربي قصير\n"
        "CAPTION: وصف عربي في سطر واحد\n"
        "===SVG===\n"
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">...</svg>'
    )

    parts = []
    if isinstance(source_image, dict) and source_image.get("data"):
        mime = str(source_image.get("mimeType") or "image/png").lower()
        if mime == "image/jpg":
            mime = "image/jpeg"
        parts.append({"inline_data": {"mime_type": mime, "data": str(source_image["data"])}})
        parts.append({"text": f"أعد رسم وتعديل هذه الصورة بأسلوب SVG فني متقن حسب الطلب:\n{full_prompt}"})
    else:
        parts.append({"text": f"صمّم وارسم بدقة وجمال وتفاصيل غنية:\n{full_prompt}"})

    payload = {
        "system_instruction": {"parts": [{"text": system_text}]},
        "contents": [{"role": "user", "parts": parts}],
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")[:240]
        raise RuntimeError(f"فشل طلب Gemini ({exc.code}): {detail}") from exc

    candidates = body.get("candidates") or []
    text_chunks = []
    if candidates:
        for part in (candidates[0].get("content") or {}).get("parts") or []:
            if isinstance(part, dict) and part.get("text"):
                text_chunks.append(part["text"])
    full_text = "\n".join(text_chunks)

    if "===SVG===" in full_text:
        header, raw_svg = full_text.split("===SVG===", 1)
    else:
        header, raw_svg = "", full_text

    title_m = re.search(r"^TITLE:\s*(.+)$", header, flags=re.I | re.M)
    cap_m = re.search(r"^CAPTION:\s*(.+)$", header, flags=re.I | re.M)
    safe_svg = sanitize_svg(raw_svg, w, h)
    if not safe_svg:
        raise RuntimeError("تعذّر توليد SVG صالح. جرّب وصفاً أوضح.")

    b64 = base64.b64encode(safe_svg.encode("utf-8")).decode("ascii")
    title = (title_m.group(1).strip() if title_m else prompt[:42]).strip()
    caption = (cap_m.group(1).strip() if cap_m else f"تم تصميم «{title}» حسب وصفك.").strip()

    return {
        "title": title,
        "caption": caption,
        "dataUrl": f"data:image/svg+xml;base64,{b64}",
        "mimeType": "image/svg+xml",
        "engine": "vector",
        "modelUsed": model,
        "aspectRatio": norm_aspect,
    }


class StudioHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def do_POST(self):
        if self.path != "/api/ai/image-studio":
            self.send_response(404)
            self.end_headers()
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(min(length, 10 * 1024 * 1024))
            data = json.loads(raw.decode("utf-8"))
            prompt = str(data.get("prompt") or "").strip()
            if not prompt:
                raise ValueError("الوصف مطلوب.")
            result = call_gemini_svg(
                prompt=prompt,
                style=str(data.get("style") or "auto"),
                aspect=str(data.get("aspectRatio") or "1:1"),
                source_image=data.get("sourceImage"),
            )
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def _send_json(self, code: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    load_dotenv()
    port = int(os.environ.get("PORT", "8002"))
    print(f"Add Cat AI Image Studio running at http://127.0.0.1:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), StudioHandler).serve_forever()
