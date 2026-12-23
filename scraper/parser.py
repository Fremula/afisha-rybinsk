#!/usr/bin/env python3
"""Afisha Rybinsk scraper.

Fetches recent posts from VK communities, classifies them with Groq (LLaMA),
stores new events in Supabase and sends a Telegram summary.
Run: python scraper/parser.py
"""

import datetime as dt
import html
import json
import os
import re
from typing import Any, Dict, List, Optional

import requests
from bs4 import BeautifulSoup
from dotenv import load_dotenv

load_dotenv()

VK_SERVICE_TOKEN = os.getenv("VK_SERVICE_TOKEN")
MISTRAL_API_KEY = os.getenv("MISTRAL_API_KEY")
SUPABASE_URL = os.getenv("SUPABASE_URL") or ""
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
TG_BOT_TOKEN = os.getenv("TG_BOT_TOKEN")
TG_CHAT_ID = os.getenv("TG_CHAT_ID")

# Нормализация SUPABASE_URL при запуске: убрать пробелы,
# убра завершающие слэши, дописать схему https://, если она не задана.
SUPABASE_URL = SUPABASE_URL.strip()
if SUPABASE_URL and not SUPABASE_URL.startswith(("http://", "https://")):
    SUPABASE_URL = "https://" + SUPABASE_URL
SUPABASE_URL = SUPABASE_URL.rstrip("/")

VK_API_VERSION = "5.199"
VK_GROUPS: List[str] = [
    "afisha_rybinsk",
    "perek_club",
    "teatr_dramy_rybinsk",
    "okzrybinsk",
    "dkvempel",
    "rybmus",
    "demino_ski",
]
POSTS_PER_GROUP = 10
# Временно расширено до 7 дней, чтобы первые запуски заполнили афишу выходных.
HOURS_WINDOW = 168

MISTRAL_API_URL = "https://api.groq.com/openai/v1/chat/completions"
MISTRAL_MODEL = "llama-3.3-70b-versatile"

ALLOWED_CATEGORIES = [
    "От людей",
    "Концерты",
    "Театр",
    "Квизы и игры",
    "Спорт",
    "Детям",
    "Другое",
]
ALLOWED_AREAS = ["Дёмино", "Кстово", "Рыбинск"]

REQUIRED_ENV_VARS = {
    "VK_SERVICE_TOKEN": VK_SERVICE_TOKEN,
    "MISTRAL_API_KEY": MISTRAL_API_KEY,
    "SUPABASE_URL": SUPABASE_URL,
    "SUPABASE_KEY": SUPABASE_KEY,
    "TG_BOT_TOKEN": TG_BOT_TOKEN,
    "TG_CHAT_ID": TG_CHAT_ID,
}



def log(message: str) -> None:
    timestamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{timestamp}] {message}", flush=True)


def require_env() -> None:
    missing = [name for name, value in REQUIRED_ENV_VARS.items() if not value]
    if missing:
        raise RuntimeError(
            "Missing environment variables: " + ", ".join(missing)
        )


def vk_api(method: str, params: Dict[str, Any]) -> Dict[str, Any]:
    params["v"] = VK_API_VERSION
    params["access_token"] = VK_SERVICE_TOKEN
    response = requests.get(
        f"https://api.vk.com/method/{method}", params=params, timeout=30
    )
    response.raise_for_status()
    data = response.json()
    if "error" in data:
        error_code = data["error"].get("error_code")
        if error_code == 100:
            log(
                f"[WARNING] VK API ошибка 100 "
                f"({data['error'].get('error_msg')}): домен пропускается"
            )
            return {}
        raise RuntimeError(
            f"VK API error {error_code}: {data['error'].get('error_msg')}"
        )
    return data["response"]


def fetch_group_posts(domain: str) -> List[Dict[str, Any]]:
    try:
        response = vk_api(
            "wall.get", {"domain": domain, "count": POSTS_PER_GROUP}
        )
    except Exception as exc:
        log(f"[{domain}] Ошибка VK API: {exc}")
        return []
    posts = response.get("items", []) if isinstance(response, dict) else []
    log(f"[{domain}] Получено постов: {len(posts)}")
    return posts


def clean_vk_text(raw: str) -> str:
    if not raw:
        return ""
    # Replace VK mention tags [club123|Имя] with the visible name.
    text = re.sub(r"\[[^\]]*\|([^\]]*)\]", r"\1", raw)
    soup = BeautifulSoup(text, "html.parser")
    text = soup.get_text("\n")
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()



def extract_photos(attachments: List[Dict[str, Any]]) -> List[str]:
    photos: List[str] = []
    for attachment in attachments or []:
        if attachment.get("type") != "photo":
            continue
        photo = attachment.get("photo", {})
        sizes = photo.get("sizes", [])
        if sizes:
            best = max(
                sizes,
                key=lambda s: (s.get("width", 0) or 0)
                * (s.get("height", 0) or 0),
            )
            url = best.get("url")
        else:
            url = photo.get("src_big") or photo.get("url")
        if url:
            photos.append(url)
    return photos[:2]

def is_post_fresh(timestamp: int) -> bool:
    now = dt.datetime.now(dt.timezone.utc)
    post_time = dt.datetime.fromtimestamp(timestamp, tz=dt.timezone.utc)
    return (now - post_time).total_seconds() <= HOURS_WINDOW * 3600


def null_if_empty(value: Any) -> Any:
    if value is None or value == "":
        return None
    return value


def supabase_has_source_url(source_url: str) -> bool:
    base = SUPABASE_URL.rstrip("/")
    url = f"{base}/rest/v1/events"
    params = {"select": "source_url", "source_url": f"eq.{source_url}"}
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
    }
    try:
        response = requests.get(
            url, params=params, headers=headers, timeout=30
        )
        response.raise_for_status()
        return bool(response.json())
    except Exception as exc:
        log(f"Ошибка проверки Supabase ({source_url}): {exc}")
        return False


def call_mistral(text: str) -> Optional[Dict[str, Any]]:
    system_prompt = (
        "Ты — редактор афиши событий города Рыбинск и пригородов (Дёмино, Кстово). "
        "Проанализируй текст поста из ВКонтакте и определи, анонсирует ли он реальное "
        "предстоящее событие. Если пост не является анонсом события (новости, мемы, "
        "объявления о потерянных животных, реклама без даты), верни строго: "
        '{"is_event": false}. Если это событие, верни JSON с полями: title, category, '
        "location_area, venue_name, address, raw_date, date (YYYY-MM-DD), raw_time, "
        "time_key (YYYY-MM-DD HH:MM), price, discounts, restrictions, max_participants, "
        "description. category: \"От людей\" — для народных/общественных встреч, "
        "походов, мастер-классов, местных собраний; для коммерческих/учрежденияских "
        "событий одна из: \"Концерты\", \"Театр\", \"Квизы и игры\", \"Спорт\", "
        "\"Детям\", \"Другое\". location_area: \"Дёмино\", \"Кстово\" или \"Рыбинск\". "
        "discounts, restrictions, max_participants — null, если не указаны. "
        "Верни только валидный JSON без дополнительного текста."
    )
    headers = {
        "Authorization": f"Bearer {MISTRAL_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": MISTRAL_MODEL,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": f"Текст поста:\n{text}"},
        ],
        "temperature": 0.2,
    }
    try:
        response = requests.post(
            MISTRAL_API_URL, headers=headers, json=payload, timeout=60
        )
        response.raise_for_status()
        data = response.json()
    except Exception as exc:
        log(f"Ошибка Groq API: {exc}")
        return None
    content = (
        data.get("choices", [{}])[0].get("message", {}).get("content", "")
    )
    if not content:
        return None
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", content, re.DOTALL)
        if match:
            try:
                return json.loads(match.group(0))
            except json.JSONDecodeError:
                return None
        return None


def normalize_event(data: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not data or data.get("is_event") is False:
        return None

    category = data.get("category") or "Другое"
    if category not in ALLOWED_CATEGORIES:
        category = "Другое"

    location_area = data.get("location_area") or "Рыбинск"
    if location_area not in ALLOWED_AREAS:
        location_area = "Рыбинск"

    date_str = (data.get("date") or "").strip()
    try:
        dt.datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        date_str = ""

    raw_time = (data.get("raw_time") or "").strip()
    time_key = (data.get("time_key") or f"{date_str} {raw_time}").strip()

    venue_name = data.get("venue_name") or ""
    return {
        "title": data.get("title") or "Без названия",
        "category": category,
        "custom_category": "",
        "date": date_str,
        "time_key": time_key,
        "raw_date": data.get("raw_date") or date_str,
        "raw_time": raw_time,
        "place": venue_name or data.get("title") or "",
        "address": data.get("address") or "",
        "venue_name": venue_name,
        "location_area": location_area,
        "discounts": null_if_empty(data.get("discounts")),
        "restrictions": null_if_empty(data.get("restrictions")),
        "price": data.get("price") or "Бесплатно",
        "max_participants": (
            int(data["max_participants"])
            if data.get("max_participants") is not None
            else None
        ),
        "description": data.get("description") or "",
        "rules": [],
    }


def insert_event(event: Dict[str, Any], source_url: str) -> bool:
    base = SUPABASE_URL.rstrip("/")
    url = f"{base}/rest/v1/events"
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    payload = {
        **event,
        "images": event.get("images", []),
        "interested": 0,
        "is_custom": False,
        "source_url": source_url,
    }
    try:
        response = requests.post(
            url, headers=headers, json=payload, timeout=30
        )
        response.raise_for_status()
        return True
    except Exception as exc:
        log(f"Ошибка вставки в Supabase ({source_url}): {exc}")
        return False


def send_telegram_summary(new_events: List[Dict[str, Any]]) -> None:
    if not new_events:
        log("Новых событий нет — отправка в Telegram пропускается.")
        return

    grassroots = [e for e in new_events if e["category"] == "От людей"]
    standard = [e for e in new_events if e["category"] != "От людей"]

    lines: List[str] = []
    lines.append(
        f"🆕 <b>Новые события в афише Рыбинска: {len(new_events)}</b>\n"
    )

    if grassroots:
        lines.append("👥 <b>От людей</b>")
        for event in grassroots:
            when = f"{event['date']} {event['raw_time']}".strip()
            place = html.escape(event["venue_name"] or event["place"])
            address = html.escape(event["address"])
            lines.append(
                f"• <b>{html.escape(event['title'])}</b> — {when}\n"
                f"  📍 {place} — {address} ({event['location_area']})\n"
                f"  💰 {html.escape(str(event['price']))}\n"
                f"  🔗 {event['source_url']}"
            )
        lines.append("")

    if standard:
        lines.append("🏢 <b>Коммерческие и учреждения</b>")
        for event in standard:
            when = f"{event['date']} {event['raw_time']}".strip()
            lines.append(
                f"• {html.escape(event['title'])} — {when}, "
                f"{event['category']}, {event['location_area']}, "
                f"{html.escape(str(event['price']))}"
            )

    text = "\n".join(lines)
    url = f"https://api.telegram.org/bot{TG_BOT_TOKEN}/sendMessage"
    payload = {
        "chat_id": TG_CHAT_ID,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    try:
        response = requests.post(url, json=payload, timeout=30)
        response.raise_for_status()
        log(f"Telegram-отправка выполнена (событий: {len(new_events)})")
    except Exception as exc:
        log(f"Ошибка отправки в Telegram: {exc}")


def process_group(domain: str) -> List[Dict[str, Any]]:
    found: List[Dict[str, Any]] = []
    posts = fetch_group_posts(domain)
    for post in posts:
        owner_id = post.get("owner_id")
        post_id = post.get("id")
        post_link = f"https://vk.com/wall{owner_id}_{post_id}"

        if post.get("is_pinned"):
            log(f"[{domain}] пропуск закреплённого поста {post_link}")
            continue
        if post.get("marked_as_ads"):
            log(f"[{domain}] пропуск рекламного поста {post_link}")
            continue
        timestamp = post.get("date", 0)
        if not is_post_fresh(timestamp):
            log(f"[{domain}] пропуск старого поста {post_link}")
            continue

        if supabase_has_source_url(post_link):
            log(f"[{domain}] уже в базе, пропуск: {post_link}")
            continue

        text = clean_vk_text(post.get("text", ""))
        if not text:
            log(f"[{domain}] пустой текст, пропуск: {post_link}")
            continue

        photos = extract_photos(post.get("attachments", []))
        log(
            f"[{domain}] новый пост: {post_link} (фото: {len(photos)})"
        )

        parsed = call_mistral(text)
        event = normalize_event(parsed)
        if event is None:
            log(f"[{domain}] не является событием, пропуск: {post_link}")
            continue

        event["images"] = photos
        if insert_event(event, post_link):
            found.append({**event, "source_url": post_link})
            log(f"[{domain}] добавлено в Supabase: {event['title']}")

    return found


def main() -> None:
    if not SUPABASE_URL:
        log(
            "Ошибка: SUPABASE_URL не задан. "
            "Укажите корректный URL Supabase в переменной окружения SUPABASE_URL."
        )
        return
    require_env()
    log(
        f"Парсер запущен. Групп: {len(VK_GROUPS)}, "
        f"окно свежести: {HOURS_WINDOW} часов"
    )
    new_events: List[Dict[str, Any]] = []
    for domain in VK_GROUPS:
        log(f"Обработка группы {domain}")
        new_events.extend(process_group(domain))
    log(f"Всего новых событий: {len(new_events)}")
    send_telegram_summary(new_events)
    log("Парсер завершён")


if __name__ == "__main__":
    main()