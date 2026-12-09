import os

from docx import Document
from pypdf import PdfReader


def extract_text(file) -> str:
    """Extract plain text from an uploaded TXT, PDF, or DOCX file-like object."""
    if hasattr(file, "seek"):
        file.seek(0)

    ext = os.path.splitext(getattr(file, "name", ""))[1].lower()

    if ext == ".txt":
        raw = file.read()
        if isinstance(raw, bytes):
            return raw.decode("utf-8-sig", errors="replace")
        return str(raw)

    if ext == ".pdf":
        pdf = PdfReader(file)
        pages = []
        for page in pdf.pages:
            extracted = page.extract_text()
            if extracted and extracted.strip():
                pages.append(extracted)
        return "\n".join(pages)

    if ext == ".docx":
        doc = Document(file)
        parts = [p.text for p in doc.paragraphs if p.text and p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                row_cells = [cell.text.strip() for cell in row.cells if cell.text and cell.text.strip()]
                if row_cells:
                    parts.append(" | ".join(dict.fromkeys(row_cells)))
        return "\n".join(parts)

    return ""
