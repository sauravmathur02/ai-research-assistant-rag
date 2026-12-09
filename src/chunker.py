"""Structure-aware chunker preserving section headers, tables, and page metadata."""

from langchain_text_splitters import RecursiveCharacterTextSplitter

DEFAULT_CHUNK_SIZE = 650
DEFAULT_CHUNK_OVERLAP = 120


def _make_splitter(
    chunk_size: int = DEFAULT_CHUNK_SIZE, chunk_overlap: int = DEFAULT_CHUNK_OVERLAP
) -> RecursiveCharacterTextSplitter:
    return RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        separators=["\n\n", "\n", ". ", " ", ""],
    )


def _split_preserving_tables(text: str, splitter: RecursiveCharacterTextSplitter) -> list[str]:
    """Keep compact pipe-delimited tables together rather than slicing mid-row when possible."""
    blocks = [b.strip() for b in text.split("\n\n") if b.strip()]
    out: list[str] = []
    pending: list[str] = []

    def flush_pending() -> None:
        if not pending:
            return
        joined = "\n\n".join(pending)
        out.extend(c for c in splitter.split_text(joined) if c.strip())
        pending.clear()

    for block in blocks:
        lines = block.splitlines()
        is_table = len(lines) >= 2 and sum(1 for ln in lines if "|" in ln) >= len(lines) // 2 + 1
        if is_table and len(block) <= DEFAULT_CHUNK_SIZE * 2:
            flush_pending()
            out.append(block)
        else:
            pending.append(block)
    flush_pending()
    return out


def chunk_segments(
    segments: list[dict], chunk_size: int = DEFAULT_CHUNK_SIZE, chunk_overlap: int = DEFAULT_CHUNK_OVERLAP
) -> list[dict]:
    """Chunk extracted segments into [{content, page, section}] preserving structural boundaries."""
    splitter = _make_splitter(chunk_size=chunk_size, chunk_overlap=chunk_overlap)
    chunks: list[dict] = []
    for seg in segments:
        raw = (seg.get("text") or "").strip()
        if not raw:
            continue
        page = seg.get("page")
        section = seg.get("section")
        for piece in _split_preserving_tables(raw, splitter):
            cleaned = piece.strip()
            if not cleaned:
                continue
            if section and not cleaned.startswith(section) and len(cleaned) + len(section) + 4 <= chunk_size + 120:
                content = f"{section}\n{cleaned}"
            else:
                content = cleaned
            chunks.append({"content": content, "page": page, "section": section})
    return chunks


def chunk_text(text: str) -> list[str]:
    """Split plain text into overlapping chunks; returns an empty list for blank input."""
    if not text or not text.strip():
        return []
    splitter = _make_splitter()
    return [chunk for chunk in _split_preserving_tables(text, splitter) if chunk.strip()]
