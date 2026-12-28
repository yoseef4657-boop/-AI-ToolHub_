#!/usr/bin/env python3
"""
Add Cat AI — Full Dual-Server Suite (Zero dependencies, Termux ready).
- User Server      (default port 8000): Serves ONLY user/index.html + public Search & Image Studio APIs.
- Developer Server (default port 8001): Password-protected control panel with Gemini dev chat,
  live internet search/fetch (SSRF-safe), persistent memory, version history/rollback,
  live publishing to User Server, and upstream update check.
"""
import argparse
import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from html import unescape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
USER_DIR = os.path.join(BASE_DIR, "user")
DEV_DIR = os.path.join(BASE_DIR, "dev")
DATA_DIR = os.path.join(BASE_DIR, "dev_data")
VERSIONS_DIR = os.path.join(DATA_DIR, "versions")
MEMORY_FILE = os.path.join(DATA_DIR, "memory.json")
USER_INDEX = os.path.join(USER_DIR, "index.html")
DEV_INDEX = os.path.join(DEV_DIR, "admin.html")
VERSION_FILE = os.path.join(BASE_DIR, "version.json")

os.makedirs(VERSIONS_DIR, exist_ok=True)

DATA_LOCK = threading.Lock()
DEV_SESSIONS = set()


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


def read_local_version():
    try:
        with open(VERSION_FILE, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return {"version": "2.0.0", "name": "Add Cat AI Full Suite"}


def load_memory():
    with DATA_LOCK:
        if not os.path.isfile(MEMORY_FILE):
            return []
        try:
            with open(MEMORY_FILE, "r", encoding="utf-8") as fh:
                data = json.load(fh)
                return data if isinstance(data, list) else []
        except Exception:
            return []


def save_memory(items):
    with DATA_LOCK:
        with open(MEMORY_FILE, "w", encoding="utf-8") as fh:
            json.dump(items[-200:], fh, ensure_ascii=False, indent=2)


def ensure_initial_version():
    if not os.path.isfile(USER_INDEX):
        return
    existing = [f for f in os.listdir(VERSIONS_DIR) if re.match(r"^v\d+\.html$", f)]
    if not existing:
        with open(USER_INDEX, "r", encoding="utf-8") as src:
            content = src.read()
        with open(os.path.join(VERSIONS_DIR, "v1.html"), "w", encoding="utf-8") as dst:
            dst.write(content)


def list_versions():
    items = []
    for name in os.listdir(VERSIONS_DIR):
        m = re.match(r"^(v(\d+))\.html$", name)
        if not m:
            continue
        vid, num = m.group(1), int(m.group(2))
        path = os.path.join(VERSIONS_DIR, name)
        st = os.stat(path)
        items.append({
            "id": vid,
            "num": num,
            "size": st.st_size,
            "updatedAt": int(st.st_mtime * 1000),
        })
    items.sort(key=lambda x: x["num"], reverse=True)
    return items


def save_new_version(html_text: str):
    with DATA_LOCK:
        versions = list_versions()
        next_num = (versions[0]["num"] + 1) if versions else 1
        vid = f"v{next_num}"
        vpath = os.path.join(VERSIONS_DIR, f"{vid}.html")
        with open(vpath, "w", encoding="utf-8") as fh:
            fh.write(html_text)
        with open(USER_INDEX, "w", encoding="utf-8") as fh:
            fh.write(html_text)
        return vid


# ---------- SSRF-Safe Web Search & Public URL Reader ----------

def is_safe_public_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
    except Exception:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "0.0.0.0") or host.endswith(".local"):
        return False
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except Exception:
        return False
    for info in infos:
        ip_str = info[4][0]
        try:
            ip_obj = ipaddress.ip_address(ip_str)
        except ValueError:
            return False
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            return False
    return True


def strip_html(html_text: str) -> str:
    text = re.sub(r"<(script|style|noscript)\b[\s\S]*?</\1>", " ", html_text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def fetch_public_page(url: str, max_chars: int = 8000):
    if not is_safe_public_url(url):
        raise ValueError("الرابط غير مسموح (يُسمح فقط بروابط الويب العامة http/https).")
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; AddCatAI-Research/2.0)",
            "Accept": "text/html,application/json,text/plain;q=0.9,*/*;q=0.5",
        },
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        final_url = resp.geturl()
        if not is_safe_public_url(final_url):
            raise ValueError("تم منع إعادة التوجيه إلى عنوان غير عام.")
        raw = resp.read(250 * 1024).decode("utf-8", errors="ignore")
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", raw, flags=re.I)
    title = strip_html(title_m.group(1)) if title_m else url
    return {
        "url": final_url,
        "title": title[:160],
        "content": strip_html(raw)[:max_chars],
    }


def search_web_live(query: str, limit: int = 6):
    q = query.strip()
    if not q:
        return []
    results = []

    # 1. Wikipedia API (Arabic first, then English fallback)
    for lang in ("ar", "en"):
        try:
            api = (
                f"https://{lang}.wikipedia.org/w/api.php?"
                + urllib.parse.urlencode({
                    "action": "query",
                    "list": "search",
                    "srsearch": q,
                    "srlimit": 3,
                    "format": "json",
                    "utf8": 1,
                })
            )
            req = urllib.request.Request(api, headers={"User-Agent": "AddCatAI/2.0"})
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            for item in (data.get("query") or {}).get("search") or []:
                title = str(item.get("title") or "")
                snippet = strip_html(str(item.get("snippet") or ""))
                url = f"https://{lang}.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}"
                results.append({
                    "source": f"Wikipedia ({lang.upper()})",
                    "title": title,
                    "url": url,
                    "snippet": snippet[:280],
                })
        except Exception:
            pass
        if len(results) >= 3:
            break

    # 2. DuckDuckGo HTML lightweight search
    try:
        ddg_url = "https://html.duckduckgo.com/html/?" + urllib.parse.urlencode({"q": q})
        req = urllib.request.Request(
            ddg_url,
            headers={"User-Agent": "Mozilla/5.0 (compatible; AddCatAI-Search/2.0)"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            html_body = resp.read(300 * 1024).decode("utf-8", errors="ignore")
        matches = re.findall(
            r'<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)</a>',
            html_body,
            flags=re.I,
        )
        snippets = re.findall(
            r'class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)</(?:a|div)>',
            html_body,
            flags=re.I,
        )
        for idx, (href, raw_title) in enumerate(matches):
            if len(results) >= limit:
                break
            real_url = href
            if "uddg=" in href:
                qp = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
                if qp.get("uddg"):
                    real_url = qp["uddg"][0]
            if not real_url.startswith(("http://", "https://")):
                continue
            results.append({
                "source": "Web",
                "title": strip_html(raw_title)[:140],
                "url": real_url,
                "snippet": strip_html(snippets[idx])[:280] if idx < len(snippets) else "",
            })
    except Exception:
        pass

    return results[:limit]


# ---------- Upgraded Gemini Engine (Single Key) ----------

STYLE_PROMPTS = {
    "auto": "editorial balanced composition, harmonious lighting, layered depth",
    "realistic": "photorealistic cinematic lighting, volumetric glow, realistic proportions, rich surface textures",
    "anime": "crisp Japanese anime illustration, expressive dynamic lineart, layered cel shading, rim highlights",
    "sakura": "Japanese sakuga anime atmosphere, blooming cherry blossom branches, drifting pink petals, golden dusk rim lighting",
    "studio3d": "clean 3D studio render aesthetic, softbox key light, smooth gradients, grounded contact shadows",
    "cyberpunk": "dark moody neon night atmosphere, sharp magenta/cyan edge lights, atmospheric perspective",
    "logo": "minimalist iconic geometric vector brand mark, perfect symmetry, high contrast, negative space mastery",
    "poster": "modern editorial graphic poster, bold layered shapes, strong focal point, visual hierarchy",
    "sketch": "expressive fine ink sketch art, cross-hatching shadows, balanced paper contrast",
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


def gemini_call(contents, system_text: str = "", model_override: str = ""):
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("يرجى ضبط GEMINI_API_KEY في ملف .env أولاً.")
    model = (model_override or os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash").strip()
    payload = {"contents": contents}
    if system_text:
        payload["system_instruction"] = {"parts": [{"text": system_text}]}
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
        with urllib.request.urlopen(req, timeout=110) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")[:300]
        raise RuntimeError(f"فشل طلب Gemini ({exc.code}): {detail}") from exc

    candidates = body.get("candidates") or []
    parts_out = []
    if candidates:
        for p in (candidates[0].get("content") or {}).get("parts") or []:
            if isinstance(p, dict) and p.get("text"):
                parts_out.append(p["text"])
    return "\n".join(parts_out), model


def generate_or_edit_image(prompt: str, style: str, aspect: str, source_image):
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("يرجى ضبط GEMINI_API_KEY في ملف .env أولاً.")

    w, h, norm_aspect = aspect_dims(aspect)
    style_hint = STYLE_PROMPTS.get(style, STYLE_PROMPTS["auto"])
    full_prompt = f"{prompt}\nArt Direction: {style_hint}"

    # Optional raster Gemini image model if the user explicitly configures GEMINI_IMAGE_MODEL in .env
    img_model = os.environ.get("GEMINI_IMAGE_MODEL", "").strip()
    if img_model:
        try:
            parts = []
            if isinstance(source_image, dict) and source_image.get("data"):
                mime = str(source_image.get("mimeType") or "image/png").lower()
                if mime == "image/jpg":
                    mime = "image/jpeg"
                parts.append({"inline_data": {"mime_type": mime, "data": str(source_image["data"])}})
                parts.append({"text": f"Edit this image faithfully according to:\n{full_prompt}"})
            else:
                parts.append({"text": full_prompt})
            payload = {
                "contents": [{"role": "user", "parts": parts}],
                "generationConfig": {"responseModalities": ["IMAGE", "TEXT"]},
            }
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{img_model}:generateContent"
            req = urllib.request.Request(
                url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=110) as resp:
                body = json.loads(resp.read().decode("utf-8"))
            for cand in body.get("candidates") or []:
                for part in (cand.get("content") or {}).get("parts") or []:
                    inline = part.get("inlineData") or part.get("inline_data")
                    if inline and inline.get("data"):
                        out_mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                        return {
                            "title": prompt[:46].strip(),
                            "caption": "تم التوليد/التعديل بمحرك صور Gemini.",
                            "dataUrl": f"data:{out_mime};base64,{inline['data']}",
                            "mimeType": out_mime,
                            "engine": "raster",
                            "modelUsed": img_model,
                            "aspectRatio": norm_aspect,
                        }
        except Exception:
            pass

    # Default single-key studio engine: High-detail multi-layer Gemini SVG composer
    system_text = (
        f'أنت محرك تصميم ورسم فني احترافي داخل منصة "Add كات اي اي".\n'
        f'أنتج لوحة SVG عالية الجودة وغنية جداً بالتفاصيل والطبقات بأبعاد viewBox="0 0 {w} {h}".\n'
        "استخدم <defs> بتدرجات linearGradient / radialGradient وفلاتر إضاءة وظلال ناعمة وطبقات خلفية ووسط ومقدمة متناسقة.\n"
        "لا تكتب أي Markdown أو شرح خارج التنسيق التالي:\n"
        "TITLE: عنوان عربي قصير\n"
        "CAPTION: وصف عربي أنيق في سطر واحد\n"
        "===SVG===\n"
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">...</svg>'
    )

    parts = []
    if isinstance(source_image, dict) and source_image.get("data"):
        mime = str(source_image.get("mimeType") or "image/png").lower()
        if mime == "image/jpg":
            mime = "image/jpeg"
        parts.append({"inline_data": {"mime_type": mime, "data": str(source_image["data"])}})
        parts.append({
            "text": f"ادرس تكوين هذه الصورة جيداً وأعد رسمها وتعديلها بأسلوب SVG احترافي متعدد الطبقات حسب الطلب:\n{full_prompt}"
        })
    else:
        parts.append({"text": f"صمّم لوحة SVG فنية متقنة متعددة الطبقات مع إضاءة وظلال وتفاصيل واضحة:\n{full_prompt}"})

    full_text, model_used = gemini_call([{"role": "user", "parts": parts}], system_text)
    if "===SVG===" in full_text:
        header, raw_svg = full_text.split("===SVG===", 1)
    else:
        header, raw_svg = "", full_text

    title_m = re.search(r"^TITLE:\s*(.+)$", header, flags=re.I | re.M)
    cap_m = re.search(r"^CAPTION:\s*(.+)$", header, flags=re.I | re.M)
    safe_svg = sanitize_svg(raw_svg, w, h)
    if not safe_svg:
        raise RuntimeError("تعذّر توليد التصميم. جرّب وصفاً أوضح أو أعد المحاولة.")

    b64 = base64.b64encode(safe_svg.encode("utf-8")).decode("ascii")
    title = (title_m.group(1).strip() if title_m else prompt[:42]).strip()
    caption = (cap_m.group(1).strip() if cap_m else f"تم تصميم «{title}» حسب وصفك.").strip()

    return {
        "title": title,
        "caption": caption,
        "dataUrl": f"data:image/svg+xml;base64,{b64}",
        "mimeType": "image/svg+xml",
        "engine": "vector",
        "modelUsed": model_used,
        "aspectRatio": norm_aspect,
    }


def extract_html_block(text: str):
    m = re.search(r"```html\s*(<!DOCTYPE[\s\S]*?</html>)\s*```", text, flags=re.I)
    if m:
        return m.group(1).strip()
    m2 = re.search(r"(<!DOCTYPE html[\s\S]*?</html>)", text, flags=re.I)
    if m2:
        return m2.group(1).strip()
    return None


# ---------- HTTP Helpers ----------

def read_json_body(handler: BaseHTTPRequestHandler, max_bytes: int = 12 * 1024 * 1024):
    length = int(handler.headers.get("Content-Length", "0"))
    raw = handler.rfile.read(min(length, max_bytes))
    return json.loads(raw.decode("utf-8") or "{}")


def send_json(handler: BaseHTTPRequestHandler, code: int, obj: dict):
    body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    handler.send_response(code)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def send_file(handler: BaseHTTPRequestHandler, path: str, content_type: str):
    if not os.path.isfile(path):
        send_json(handler, 404, {"error": "Not found"})
        return
    with open(path, "rb") as fh:
        body = fh.read()
    handler.send_response(200)
    handler.send_header("Content-Type", content_type)
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


# ---------- USER SERVER (Port 8000) ----------

class UserHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/", "/index.html"):
            send_file(self, USER_INDEX, "text/html; charset=utf-8")
            return
        if parsed.path == "/api/health":
            send_json(self, 200, {"ok": True, "server": "user", "version": read_local_version().get("version")})
            return
        if parsed.path == "/api/search":
            q = urllib.parse.parse_qs(parsed.query).get("q", [""])[0]
            try:
                items = search_web_live(q, limit=8)
                send_json(self, 200, {"query": q, "results": items})
            except Exception as exc:
                send_json(self, 500, {"error": str(exc)})
            return
        send_json(self, 404, {"error": "Not found"})

    def do_POST(self):
        if self.path == "/api/image-studio":
            try:
                data = read_json_body(self)
                prompt = str(data.get("prompt") or "").strip()
                if not prompt:
                    raise ValueError("الوصف مطلوب.")
                res = generate_or_edit_image(
                    prompt=prompt,
                    style=str(data.get("style") or "auto"),
                    aspect=str(data.get("aspectRatio") or "1:1"),
                    source_image=data.get("sourceImage"),
                )
                send_json(self, 200, res)
            except Exception as exc:
                send_json(self, 500, {"error": str(exc)})
            return
        send_json(self, 404, {"error": "Not found"})


# ---------- DEVELOPER SERVER (Port 8001) ----------

class DevHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def _is_authed(self) -> bool:
        tok = (self.headers.get("X-Dev-Token") or "").strip()
        return bool(tok) and tok in DEV_SESSIONS

    def _require_auth(self) -> bool:
        if not self._is_authed():
            send_json(self, 401, {"error": "يلزم تسجيل الدخول كـ مطوّر."})
            return False
        return True

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/", "/admin.html"):
            send_file(self, DEV_INDEX, "text/html; charset=utf-8")
            return
        if parsed.path == "/user-preview":
            send_file(self, USER_INDEX, "text/html; charset=utf-8")
            return
        if parsed.path == "/api/dev/state":
            if not self._require_auth():
                return
            html = ""
            if os.path.isfile(USER_INDEX):
                with open(USER_INDEX, "r", encoding="utf-8") as fh:
                    html = fh.read()
            send_json(self, 200, {
                "html": html,
                "versions": list_versions(),
                "memory": load_memory(),
                "localVersion": read_local_version(),
                "hasKey": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
                "imageModel": os.environ.get("GEMINI_IMAGE_MODEL", "").strip(),
            })
            return
        if parsed.path == "/api/dev/web-search":
            if not self._require_auth():
                return
            q = urllib.parse.parse_qs(parsed.query).get("q", [""])[0]
            try:
                send_json(self, 200, {"query": q, "results": search_web_live(q, limit=8)})
            except Exception as exc:
                send_json(self, 500, {"error": str(exc)})
            return
        send_json(self, 404, {"error": "Not found"})

    def do_POST(self):
        if self.path == "/api/dev/login":
            try:
                data = read_json_body(self)
                supplied = str(data.get("password") or "")
                expected = os.environ.get("DEV_PASSWORD", "addcat123")
                if not hmac.compare_digest(supplied.encode("utf-8"), expected.encode("utf-8")):
                    send_json(self, 403, {"error": "كلمة المرور غير صحيحة."})
                    return
                token = secrets.token_urlsafe(32)
                DEV_SESSIONS.add(token)
                send_json(self, 200, {"token": token})
            except Exception as exc:
                send_json(self, 500, {"error": str(exc)})
            return

        if not self._require_auth():
            return

        try:
            data = read_json_body(self)
        except Exception:
            send_json(self, 400, {"error": "JSON غير صالح."})
            return

        if self.path == "/api/dev/fetch-url":
            try:
                url = str(data.get("url") or "").strip()
                send_json(self, 200, fetch_public_page(url))
            except Exception as exc:
                send_json(self, 400, {"error": str(exc)})
            return

        if self.path == "/api/dev/image-studio":
            try:
                prompt = str(data.get("prompt") or "").strip()
                if not prompt:
                    raise ValueError("الوصف مطلوب.")
                res = generate_or_edit_image(
                    prompt=prompt,
                    style=str(data.get("style") or "auto"),
                    aspect=str(data.get("aspectRatio") or "1:1"),
                    source_image=data.get("sourceImage"),
                )
                send_json(self, 200, res)
            except Exception as exc:
                send_json(self, 500, {"error": str(exc)})
            return

        if self.path == "/api/dev/apply":
            html_text = str(data.get("html") or "")
            if "<html" not in html_text.lower() or "</html>" not in html_text.lower():
                send_json(self, 400, {"error": "الكود يجب أن يكون صفحة HTML كاملة."})
                return
            vid = save_new_version(html_text)
            note = str(data.get("note") or "").strip()
            if note:
                mem = load_memory()
                mem.append({"id": int(time.time() * 1000), "text": note, "version": vid})
                save_memory(mem)
            send_json(self, 200, {"version": vid, "versions": list_versions(), "memory": load_memory()})
            return

        if self.path == "/api/dev/rollback":
            vid = str(data.get("version") or "").strip()
            if not re.match(r"^v\d+$", vid):
                send_json(self, 400, {"error": "رقم إصدار غير صالح."})
                return
            vpath = os.path.join(VERSIONS_DIR, f"{vid}.html")
            if not os.path.isfile(vpath):
                send_json(self, 404, {"error": "الإصدار غير موجود."})
                return
            with open(vpath, "r", encoding="utf-8") as fh:
                html_text = fh.read()
            with open(USER_INDEX, "w", encoding="utf-8") as fh:
                fh.write(html_text)
            send_json(self, 200, {"version": vid, "html": html_text})
            return

        if self.path == "/api/dev/memory":
            action = str(data.get("action") or "add")
            mem = load_memory()
            if action == "delete":
                target_id = data.get("id")
                mem = [m for m in mem if m.get("id") != target_id]
            elif action == "clear":
                mem = []
            else:
                txt = str(data.get("text") or "").strip()
                if txt:
                    mem.append({"id": int(time.time() * 1000), "text": txt, "version": "note"})
            save_memory(mem)
            send_json(self, 200, {"memory": mem})
            return

        if self.path == "/api/dev/check-update":
            upstream = os.environ.get(
                "ADDCAT_UPSTREAM_URL",
                "https://ais-dev-siizzxu2dmpeq3ozpwvhpc-627605691953.europe-west1.run.app",
            ).rstrip("/")
            local_v = read_local_version()
            try:
                req = urllib.request.Request(
                    f"{upstream}/full-suite/version.json",
                    headers={"User-Agent": "AddCatAI-Updater/2.0"},
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    remote_v = json.loads(resp.read().decode("utf-8"))
                send_json(self, 200, {
                    "ok": True,
                    "upstream": upstream,
                    "local": local_v,
                    "remote": remote_v,
                    "updateAvailable": remote_v.get("version") != local_v.get("version"),
                })
            except Exception as exc:
                send_json(self, 200, {
                    "ok": False,
                    "upstream": upstream,
                    "local": local_v,
                    "error": str(exc),
                })
            return

        if self.path == "/api/dev/chat":
            try:
                message = str(data.get("message") or "").strip()
                use_web = bool(data.get("useWeb"))
                current_html = str(data.get("currentHtml") or "")
                if not message:
                    raise ValueError("اكتب تعليمات التطوير أولاً.")

                web_sources = []
                web_context = ""
                url_m = re.search(r"https?://[^\s<>\"']+", message)
                if url_m and use_web:
                    try:
                        page = fetch_public_page(url_m.group(0), max_chars=5000)
                        web_sources.append({"source": "URL", "title": page["title"], "url": page["url"], "snippet": page["content"][:220]})
                        web_context += f"\n\n[محتوى الرابط {page['url']}]:\n{page['content']}"
                    except Exception as exc:
                        web_context += f"\n\n[تعذر قراءة الرابط: {exc}]"
                if use_web:
                    found = search_web_live(message, limit=5)
                    web_sources.extend(found)
                    if found:
                        lines = [f"- {r['title']} ({r['url']}): {r['snippet']}" for r in found]
                        web_context += "\n\n[نتائج البحث الحي من الإنترنت]:\n" + "\n".join(lines)

                memory_items = load_memory()[-15:]
                mem_text = "\n".join(f"- {m.get('text')}" for m in memory_items if m.get("text"))

                mem_block = ("ذاكرة المطورين المحفوظة:\n" + mem_text) if mem_text else ""
                system_text = (
                    "أنت مطوّر Add كات اي اي الخاص وتعمل حصرياً مع مالك المشروع ومطوّريه.\n"
                    "تستجيب مباشرة لكل طلبات البرمجة والتصميم وتحسين الأداء والبحث وتطوير الملفات بدون تردد غير مبرر في المهام البرمجية المشروعة.\n"
                    "عندما يطلب المطوّر تعديلاً على واجهة المستخدم (index.html)، اكتب شرحاً موجزاً ثم أرفق كود HTML الكامل والمحدّث داخل بلوك ```html ... ``` بحيث يشمل <!DOCTYPE html> حتى </html>.\n"
                    "حافظ دائماً على دعم اللغة العربية RTL وتوافق الموبايل، ولا تُدرج أي لوحة مطوّر داخل ملف المستخدمين index.html، ولا تضع أي مفاتيح API داخل HTML.\n"
                    "الاعتماد المعماري: يتم الحفاظ على اتصال واجهة المستخدم بالمسارات /api/search و /api/image-studio.\n"
                    + mem_block
                )

                user_prompt = message
                if web_context:
                    user_prompt += web_context
                if current_html and any(k in message.lower() for k in ("عدل", "عدّل", "اضف", "أضف", "غير", "غيّر", "طور", "طوّر", "اصلح", "أصلح", "صمم", "صمّم", "html", "css", "button", "dark", "add", "fix", "update", "build")):
                    user_prompt += f"\n\n[الكود الحالي لملف user/index.html]:\n```html\n{current_html[:28000]}\n```"

                reply_text, model_used = gemini_call([{"role": "user", "parts": [{"text": user_prompt}]}], system_text)
                new_html = extract_html_block(reply_text)

                # Save concise instruction to persistent developer memory
                mem = load_memory()
                mem.append({"id": int(time.time() * 1000), "text": message[:160], "version": "chat"})
                save_memory(mem)

                send_json(self, 200, {
                    "reply": reply_text,
                    "newHtml": new_html,
                    "sources": web_sources,
                    "modelUsed": model_used,
                    "memory": load_memory(),
                })
            except Exception as exc:
                send_json(self, 500, {"error": str(exc)})
            return

        send_json(self, 404, {"error": "Not found"})


def main():
    load_dotenv()
    ensure_initial_version()
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["both", "user", "dev"], default="both")
    args = parser.parse_args()

    user_port = int(os.environ.get("USER_PORT", "8000"))
    dev_port = int(os.environ.get("DEV_PORT", "8001"))

    threads = []
    if args.mode in ("both", "user"):
        u_srv = ThreadingHTTPServer(("0.0.0.0", user_port), UserHandler)
        print(f"[USER SERVER]      http://127.0.0.1:{user_port}")
        t = threading.Thread(target=u_srv.serve_forever, daemon=True)
        t.start()
        threads.append(t)

    if args.mode in ("both", "dev"):
        d_srv = ThreadingHTTPServer(("0.0.0.0", dev_port), DevHandler)
        print(f"[DEVELOPER SERVER] http://127.0.0.1:{dev_port}/admin.html")
        t = threading.Thread(target=d_srv.serve_forever, daemon=True)
        t.start()
        threads.append(t)

    print("Press Ctrl+C to stop.")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
