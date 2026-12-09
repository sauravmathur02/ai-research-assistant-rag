"""Generate TypeScript schema interfaces from FastAPI's OpenAPI specification.

Usage:
    python -m scripts.gen_api_types
"""

from pathlib import Path
from typing import Any

import api

OUT = Path(__file__).resolve().parents[1] / "frontend" / "src" / "api" / "schema.ts"


def _ts_type(schema: dict[str, Any]) -> str:
    if "$ref" in schema:
        return schema["$ref"].rsplit("/", 1)[-1]
    if "enum" in schema:
        return " | ".join(repr(v).replace("'", '"') for v in schema["enum"])
    if "anyOf" in schema:
        return " | ".join(dict.fromkeys(_ts_type(s) for s in schema["anyOf"]))
    kind = schema.get("type")
    if kind == "null":
        return "null"
    if kind in {"integer", "number"}:
        return "number"
    if kind == "boolean":
        return "boolean"
    if kind == "string":
        return "string"
    if kind == "array":
        item_t = _ts_type(schema.get("items", {}))
        return f"Array<{item_t}>"
    if kind == "object":
        return "Record<string, unknown>"
    return "unknown"


def generate() -> str:
    spec = api.app.openapi()
    schemas: dict[str, Any] = spec.get("components", {}).get("schemas", {})
    lines = [
        "// Auto-generated from FastAPI OpenAPI schema via `python -m scripts.gen_api_types`.",
        "// Do not edit manually.",
        "",
    ]
    for name in sorted(schemas):
        defn = schemas[name]
        props: dict[str, Any] = defn.get("properties", {})
        required = set(defn.get("required", []))
        lines.append(f"export interface {name} {{")
        for prop_name, prop_schema in props.items():
            opt = "" if prop_name in required else "?"
            lines.append(f"  {prop_name}{opt}: {_ts_type(prop_schema)};")
        lines.append("}")
        lines.append("")
    return "\n".join(lines)


def main() -> int:
    OUT.write_text(generate(), encoding="utf-8")
    print(f"Wrote OpenAPI schemas to {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
