"""Minimal BibTeX -> HTML citations for the static site.

In site/index.html, write
    [@key]          -> (Author 2020)
    [@a; @b]        -> (Author 2020; Other 2021)
    [-@key]         -> (2020)                 (year only)
    @key            -> Author (2020)          (narrative)
and put <!--REFERENCES--> where the reference list should go. Only cited entries are
listed. An unknown key raises an error so broken citations fail the build.
"""

from __future__ import annotations

import html
import re
from pathlib import Path

LATEX = {
    r"{\'e}": "é",
    r"{\'a}": "á",
    r"{\'A}": "Á",
    r"{\^o}": "ô",
    r"{\"a}": "ä",
    r"{\"o}": "ö",
    r"{\"u}": "ü",
    r"{\l}": "ł",
    r"\&": "&",
    "--": "–",
}


def _detex(s: str) -> str:
    for k, v in LATEX.items():
        s = s.replace(k, v)
    return re.sub(r"\s+", " ", s.replace("{", "").replace("}", "")).strip()


def parse(path: Path) -> dict[str, dict]:
    text = re.sub(r"(?m)^\s*%.*$", "", path.read_text())
    out = {}
    for m in re.finditer(r"@(\w+)\s*\{\s*([^,\s]+)\s*,", text):
        kind, key, i = m.group(1).lower(), m.group(2), m.end()
        depth, j = 1, i
        while depth and j < len(text):
            depth += {"{": 1, "}": -1}.get(text[j], 0)
            j += 1
        body = text[i : j - 1]
        fields = {}
        for f in re.finditer(r"(\w+)\s*=\s*", body):
            k, p = f.group(1).lower(), f.end()
            if body[p] == "{":
                d, q = 1, p + 1
                while d:
                    d += {"{": 1, "}": -1}.get(body[q], 0)
                    q += 1
                fields[k] = body[p + 1 : q - 1]
            else:
                fields[k] = re.match(r"[^,\n]+", body[p:]).group(0).strip()
        out[key] = {"type": kind, **fields}
    return out


def _authors(e: dict) -> list[tuple[str, str]]:
    """[(last, first)]; organisations ({...}) come back as (name, '')."""
    raw = e.get("author", "")
    res = []
    names, depth, cur = [], 0, ""
    for tok in re.split(r"(\s+and\s+|[{}])", raw):  # split on "and" only outside braces
        if tok == "{":
            depth += 1
        elif tok == "}":
            depth -= 1
        if depth == 0 and tok and re.fullmatch(r"\s+and\s+", tok):
            names.append(cur)
            cur = ""
        else:
            cur += tok or ""
    names.append(cur)
    for a in names:
        a = a.strip()
        if a.startswith("{") and a.endswith("}"):
            res.append((_detex(a), ""))
        elif a == "others":
            res.append(("others", ""))
        elif "," in a:
            last, first = a.split(",", 1)
            res.append((_detex(last), _detex(first)))
        else:
            res.append((_detex(a), ""))
    return res


def _short(e: dict) -> str:
    au = _authors(e)
    names = [a[0] for a in au if a[0] != "others"]
    if len(au) >= 3 or "others" in [a[0] for a in au]:
        return f"{names[0]} et al."
    return " and ".join(names)


def _initials(first: str) -> str:
    return " ".join(p[0] + "." for p in re.split(r"[\s.]+", first) if p and p[0].isalpha())


def _full_authors(e: dict) -> str:
    parts = []
    for last, first in _authors(e):
        parts.append("et al." if last == "others" else (f"{last}, {_initials(first)}" if first else last))
    if len(parts) == 1:
        return parts[0]
    if parts[-1] == "et al.":
        return ", ".join(parts[:-1]) + ", et al."
    return ", ".join(parts[:-1]) + ", and " + parts[-1]


def reference_html(key: str, e: dict) -> str:
    t = lambda k: html.escape(_detex(e[k])) if k in e else ""  # noqa: E731
    s = f"{html.escape(_full_authors(e))} ({t('year')}). "
    if e["type"] == "article":
        s += f"{t('title')}. <i>{t('journal')}</i>"
        if "volume" in e:
            s += f", {t('volume')}" + (f"({t('number')})" if "number" in e else "")
        if "pages" in e:
            s += f", {t('pages')}"
        s += "."
    elif e["type"] == "inproceedings":
        s += f"{t('title')}. In <i>{t('booktitle')}</i>"
        if "volume" in e:
            s += f", {t('volume')}" + (f"({t('number')})" if "number" in e else "")
        if "pages" in e:
            s += f", {t('pages')}"
        s += "."
    elif e["type"] == "book":
        s += f"<i>{t('title')}</i>. {t('address')}: {t('publisher')}."
    else:
        s += f"<i>{t('title')}</i>." + (f" {t('note')}." if "note" in e else "")
    if "doi" in e:
        s += f' <a href="https://doi.org/{t("doi")}">https://doi.org/{t("doi")}</a>'
    elif "url" in e:
        s += f' <a href="{t("url")}">{t("url")}</a>'
    return f'<li id="ref-{key}">{s}</li>'


def render(page: str, bib: dict[str, dict]) -> str:
    cited: list[str] = []

    def use(key: str) -> dict:
        if key not in bib:
            raise KeyError(f"citation @{key} is not in references.bib")
        if key not in cited:
            cited.append(key)
        return bib[key]

    def paren(m):
        items = []
        for part in m.group(1).split(";"):
            part = part.strip()
            year_only = part.startswith("-@")
            key = part.lstrip("-@")
            e = use(key)
            label = _detex(e["year"]) if year_only else f"{_short(e)} {_detex(e['year'])}"
            items.append(f'<a class="cite" href="#ref-{key}">{html.escape(label)}</a>')
        return "(" + "; ".join(items) + ")"

    page = re.sub(r"\[(-?@[\w-]+(?:\s*;\s*-?@[\w-]+)*)\]", paren, page)

    def narrative(m):
        key = m.group(1)
        e = use(key)
        return f'{html.escape(_short(e))} (<a class="cite" href="#ref-{key}">{_detex(e["year"])}</a>)'

    page = re.sub(r"(?<![\w/.])@([a-z][\w-]*\d{2,4}\w*)\b", narrative, page)
    refs = sorted(cited, key=lambda k: (_full_authors(bib[k]).lower(), bib[k].get("year", "")))
    return page.replace(
        "<!--REFERENCES-->", '<ul class="refs">' + "".join(reference_html(k, bib[k]) for k in refs) + "</ul>"
    )
