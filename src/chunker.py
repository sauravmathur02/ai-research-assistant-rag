from langchain_text_splitters import RecursiveCharacterTextSplitter


def chunk_text(text: str) -> list[str]:
    """Split text into overlapping chunks; returns an empty list for blank input."""
    if not text or not text.strip():
        return []

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=600,
        chunk_overlap=120,
        separators=["\n\n", "\n", " ", ""],
    )

    return [chunk for chunk in splitter.split_text(text) if chunk.strip()]
