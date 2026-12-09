"""Document loaders returning structured segments (with page/section metadata) or plain text."""

import os
import re

from docx import Document
from pypdf import PdfReader

_HEADING_RE = re.compile(r"^(?:#{1,6}\s+(.+)|(\d+(?:\.\d+)*\.?\s+[A-Z][^\n]{2,70})|([A-Z][A-Za-z0-9 /&\-]{2,55}))$")


def _looks_like_heading(line: str, prev_blank: bool = True) -> str | None:
    s = line.strip()
    if not s or len(s) > 80 or s.endswith((".", ",", ";", "?", "!")) or "|" in s:
        return None
    if s.startswith("#"):
        return s.lstrip("#").strip()[:255] or None
    if prev_blank and _HEADING_RE.match(s) and len(s.split()) <= 9:
        return s[:255]
    return None


def _split_sections(text: str, page: int | None = None) -> list[dict]:
    """Split text blocks into section-tagged segments while keeping pipe tables grouped."""
    lines = text.splitlines()
    segments: list[dict] = []
    current_section: str | None = None
    buf: list[str] = []

    def flush() -> None:
        body = "\n".join(buf).strip()
        if body:
            segments.append({"text": body, "page": page, "section": current_section})
        buf.clear()

    prev_blank = True
    for line in lines:
        heading = _looks_like_heading(line, prev_blank=prev_blank)
        if heading:
            flush()
            current_section = heading
            buf.append(line.strip())
        else:
            buf.append(line)
        prev_blank = not line.strip()
    flush()
    return segments


def extract_segments(file) -> list[dict]:
    """Extract structure-aware segments ([{text, page, section}]) from TXT, PDF, or DOCX."""
    if hasattr(file, "seek"):
        file.seek(0)

    ext = os.path.splitext(getattr(file, "name", ""))[1].lower()

    if ext == ".txt":
        raw = file.read()
        text = raw.decode("utf-8-sig", errors="replace") if isinstance(raw, bytes) else str(raw)
        return _split_sections(text, page=None) if text.strip() else []

    if ext == ".pdf":
        pdf = PdfReader(file)
        segments: list[dict] = []
        for page_num, page in enumerate(pdf.pages, start=1):
            extracted = page.extract_text()
            if extracted and extracted.strip():
                segments.extend(_split_sections(extracted, page=page_num))
        return segments

    if ext == ".docx":
        doc = Document(file)
        segments = []
        current_section: str | None = None
        buf: list[str] = []

        def flush_docx() -> None:
            body = "\n".join(buf).strip()
            if body:
                segments.append({"text": body, "page": None, "section": current_section})
            buf.clear()

        for p in doc.paragraphs:
            txt = (p.text or "").strip()
            if not txt:
                continue
            style_name = (getattr(p.style, "name", "") or "").lower()
            is_heading = "heading" in style_name or style_name == "title"
            if is_heading or _looks_like_heading(txt, prev_blank=True):
                flush_docx()
                current_section = txt[:255]
                buf.append(txt)
            else:
                buf.append(txt)
        flush_docx()

        for t_idx, table in enumerate(doc.tables, start=1):
            table_lines = []
            for row in table.rows:
                row_cells = [cell.text.strip() for cell in row.cells if cell.text and cell.text.strip()]
                if row_cells:
                    table_lines.append(" | ".join(dict.fromkeys(row_cells)))
            if table_lines:
                segments.append(
                    {
                        "text": "\n".join(table_lines),
                        "page": None,
                        "section": current_section or f"Table {t_idx}",
                    }
                )
        return segments

    return []


def extract_text(file) -> str:
    """Extract plain text from an uploaded TXT, PDF, or DOCX file-like object."""
    segments = extract_segments(file)
    return "\n\n".join(seg["text"] for seg in segments if seg.get("text"))
