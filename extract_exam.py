from __future__ import annotations

import json
import re
from pathlib import Path

import pymupdf


ROOT = Path(__file__).parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)
pdfs = sorted(ROOT.glob("*.pdf"))
questions: list[dict] = []
files: list[dict] = []
year_pattern = re.compile(r"(?:19|20)\d{2}")
numbered = re.compile(r"^\s*(\d{1,2})[.)]\s*(?:(?:Feladat|feladat)\b\s*)?(.+)$", re.I)
option_start = re.compile(r"^\s*([a-f])[\).]\s*", re.I)
heading = re.compile(r"^(?:[IVX]+\.?\s*)?(?:tesztfeladatsor|tesztfeladat|feladatsor)\s*[-–:]?\s*(.*)$", re.I)


def tidy(value: str) -> str:
    value = re.sub(r"\s+", " ", value).strip()
    return value.replace("\u00ad", "")


for source in pdfs:
    doc = pymupdf.open(source)
    found_year = year_pattern.search(source.stem)
    if not found_year:
        text = " ".join(page.get_text() for page in doc[:3])
        found_year = year_pattern.search(text)
    year = int(found_year.group(0)) if found_year else 0
    if source.stem.lower().startswith("szoftverfejleszto-megoldas"):
        year = 2016

    files.append({"year": year, "name": source.name, "pages": len(doc), "size": source.stat().st_size})
    section = "Vegyes témakörök"
    page_lines: list[tuple[str, bool, int, float]] = []
    for page_num, page in enumerate(doc):
        page_lines.clear()
        raw = page.get_text("dict")
        line_items = []
        for block in raw.get("blocks", []):
            for line in block.get("lines", []):
                spans = line.get("spans", [])
                text = tidy("".join(s.get("text", "") for s in spans))
                if text:
                    y = min(s["bbox"][1] for s in spans)
                    x = min(s["bbox"][0] for s in spans)
                    line_items.append((y, x, text, spans))
        line_items.sort(key=lambda row: (round(row[0], 1), row[1]))
        for _, _, text, spans in line_items:
            if len(text) <= 3 or re.match(r"^\d+/\d+$", text):
                continue
            if heading.match(text):
                section_text = heading.match(text).group(1)
                section = tidy(section_text) or "Vegyes témakörök"
            match = option_start.match(text)
            bold_content = False
            if match:
                bold_content = any(
                    (s.get("flags", 0) & 16)
                    and tidy(s.get("text", ""))
                    and tidy(s.get("text", "")).lower() not in (match.group(1).lower() + ")", match.group(1).lower() + ".")
                    for s in spans
                )
                page_lines.append((text, bold_content, page_num + 1, min(s["bbox"][1] for s in spans)))
            else:
                has_bold = any((s.get("flags", 0) & 16) and tidy(s.get("text", "")) for s in spans)
                page_lines.append((text, has_bold, page_num + 1, min(s["bbox"][1] for s in spans)))

        # Parse question blocks on each page, preserving the exam's marked correct answers.
        blocks: list[list[tuple[str, bool, int, float]]] = []
        current: list[tuple[str, bool, int, float]] | None = None
        for item in page_lines:
            if numbered.match(item[0]):
                if current:
                    blocks.append(current)
                current = [item]
            elif current is not None:
                current.append(item)
        if current:
            blocks.append(current)

        parsed_blocks: list[tuple[list[tuple[str, bool, int, float]], dict]] = []
        for block in blocks:
            m = numbered.match(block[0][0])
            if not m:
                continue
            options: list[dict] = []
            first_prompt = tidy(m.group(2))
            first_prompt = tidy(re.sub(r"\s+\d+\s+pont\b.*$", "", first_prompt, flags=re.I))
            prompt_parts: list[str] = [] if first_prompt.lower().startswith("feladat") or first_prompt.lower().startswith("tesztfeladatsor") else [first_prompt]
            answer_letters: list[str] = []
            for text, is_bold, pg, _y in block[1:]:
                om = option_start.match(text)
                if om:
                    letter = om.group(1).lower()
                    body = tidy(text[om.end():])
                    if body:
                        options.append({"key": letter, "text": body})
                        if is_bold:
                            answer_letters.append(letter)
                elif re.match(r"^\d+\s+pont\b", text, re.I):
                    continue
                elif options:
                    # Keep continuation lines attached to the last option, unless they look like a new header.
                    options[-1]["text"] = tidy(options[-1]["text"] + " " + text)
                    if is_bold and options[-1]["key"] not in answer_letters:
                        answer_letters.append(options[-1]["key"])
                elif not re.match(r"^(?:\d+\s+pont|\d+\.\s*Feladat)", text, re.I):
                    prompt_parts.append(text)
            prompt = tidy(" ".join(prompt_parts))
            if len(options) < 2 or not prompt or not answer_letters:
                continue
            # Ignore explanatory pairing tables and non-selectable written tasks.
            if len(prompt) < 10:
                continue
            question = {
                "year": year,
                "category": section,
                "question": prompt,
                "options": options,
                "answer": answer_letters,
                "source": source.name,
                "page": block[0][2],
                "questionNumber": int(m.group(1)),
            }
            questions.append(question)
            parsed_blocks.append((block, question))

        # Preserve source figures used by questions as cropped image assets.
        assets = ROOT / "public" / "images"
        assets.mkdir(parents=True, exist_ok=True)
        for image_num, image in enumerate(page.get_images(full=True), start=1):
            xref = image[0]
            rects = page.get_image_rects(xref)
            if not rects or not parsed_blocks:
                continue
            rect = rects[0]
            nearest = min(parsed_blocks, key=lambda item: abs(item[0][0][3] - rect.y0))[1]
            filename = f"{year}-{nearest['questionNumber']}-{page_num+1}-{image_num}.png"
            clip = rect + (-18, -18, 18, 18)
            page.get_pixmap(matrix=pymupdf.Matrix(2, 2), clip=clip, alpha=False).save(assets / filename)
            nearest.setdefault("images", []).append(f"/images/{filename}")

(DATA / "questions.json").write_text(json.dumps(questions, ensure_ascii=False, indent=2), encoding="utf-8")
(DATA / "sources.json").write_text(json.dumps(files, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"sources": files, "questions": len(questions), "byYear": {str(y): sum(q["year"] == y for q in questions) for y in sorted({q["year"] for q in questions})}}, ensure_ascii=False, indent=2))
