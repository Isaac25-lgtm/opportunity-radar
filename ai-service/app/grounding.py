"""Checks that model output only uses facts found in what the user gave us.

The product promise is "never invent facts". The model is told the same thing, but these checks are
what enforce it: anything that cannot be traced back to the source is removed or rejected.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path

_NON_WORD = re.compile(r"[^0-9a-z]+")
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
_PLACEHOLDER = re.compile(r"\[[^\]]{0,200}\]")
_YEAR = re.compile(r"(19|20)\d\d")
_MONTH_NAMES = (
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
)
_MONTH = "|".join(f"{m}|{m[:3]}" for m in _MONTH_NAMES) + "|sept"
_DAY = r"(\d{1,2})(?:st|nd|rd|th)?"
# Names and nationalities, the same list as shared/countries.ts (a test keeps them equal).
_COUNTRIES: dict[str, list[str]] = json.loads((Path(__file__).parent / "countries.json").read_text("utf-8"))
# Words that may start with a capital without being a new name.
_COMMON_CAPS = {
    "i", "dear", "yours", "sincerely", "faithfully", "regards", "thank", "thanks", "kind", "best",
    "the", "a", "an", "in", "as", "at", "my", "with", "for", "and", "this", "these", "during",
    "while", "since", "led", "managed", "built", "designed", "delivered", "developed", "improved",
    "created", "reduced", "increased", "coordinated", "supported", "trained", "wrote", "prepared",
}


def norm(text: str) -> str:
    """Lowercase and keep only letters and digits, single-spaced."""
    return _NON_WORD.sub(" ", text.lower()).strip()


def _plain(text: str) -> str:
    return norm("".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)))


def _dates(text: str) -> set[tuple[int, int, int]]:
    """Every (year, month, day) the text states; day 0 when only the month is given."""
    t = text.lower()
    found: set[tuple[int, int, int]] = set()

    def add(year: str, month: str, day: str | None = None) -> None:
        m = int(month) if month.isdigit() else [n[:3] for n in _MONTH_NAMES].index(month[:3]) + 1
        d = int(day) if day else 0
        if 1 <= m <= 12 and d <= 31:
            found.update({(int(year), m, d), (int(year), m, 0)})

    for y, m, d in re.findall(r"\b((?:19|20)\d\d)[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\b", t):
        add(y, m, d)
    # 03/04/2026 is April in most of the world and March in the United States: either reading is stated.
    for a, b, y in re.findall(r"\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)\d\d)\b", t):
        add(y, b, a)
        add(y, a, b)
    for m, y in re.findall(r"(?<![\d/.-])(\d{1,2})[-/.]((?:19|20)\d\d)\b", t):
        add(y, m)
    for d, m, y in re.findall(rf"\b{_DAY}(?:\s+of)?[\s-]+({_MONTH})\b[\s.,-]*((?:19|20)\d\d)\b", t):
        add(y, m, d)
    for m, d, y in re.findall(rf"\b({_MONTH})\b\.?\s+{_DAY},?\s+((?:19|20)\d\d)\b", t):
        add(y, m, d)
    # "March 2019", "Mar. 2019", and the first month of "March to June 2019".
    for m, y in re.findall(rf"\b({_MONTH})\b(?=[^\d\n]{{0,25}}((?:19|20)\d\d)\b)", t):
        add(y, m)
    for y, m in re.findall(rf"\b((?:19|20)\d\d)\s+({_MONTH})\b", t):
        add(y, m)
    return found


def tokens(text: str) -> list[str]:
    return [t for t in norm(text).split(" ") if t]


class Source:
    """The text an answer must be grounded in, prepared once."""

    def __init__(self, *texts: str) -> None:
        joined = "\n".join(t for t in texts if t)
        self.normalized = f" {norm(joined)} "
        self.words = set(tokens(joined))
        self.numbers = {n.replace(",", "") for n in _NUMBER.findall(joined)}
        self.dates = _dates(joined)
        self.raw = joined
        self.plain = f" {_plain(joined)} "

    def contains(self, value: str) -> bool:
        """True when the value appears in the source as a run of whole words."""
        v = norm(value)
        return not v or f" {v} " in self.normalized

    def coverage(self, text: str) -> float:
        """Share of the text's words that also appear in the source (1.0 for empty text)."""
        ws = tokens(text)
        if not ws:
            return 1.0
        return sum(1 for w in ws if w in self.words) / len(ws)

    def new_numbers(self, text: str) -> list[str]:
        """Numbers in `text` (outside [placeholders]) that do not appear in the source."""
        visible = _PLACEHOLDER.sub(" ", text)
        found = {n.replace(",", "") for n in _NUMBER.findall(visible)}
        return sorted(n for n in found if n not in self.numbers)

    def new_names(self, text: str) -> list[str]:
        """Capitalised words mid-sentence that the source never mentions: likely invented names."""
        visible = _PLACEHOLDER.sub(" ", text)
        out: list[str] = []
        for sentence in re.split(r"(?<=[.!?:])\s+|\n+", visible):
            words = re.findall(r"[A-Za-z][A-Za-z'&-]*", sentence)
            for w in words[1:]:
                low = w.lower().strip("'")
                if w[0].isupper() and low not in _COMMON_CAPS and low not in self.words:
                    out.append(w)
        return sorted(set(out))

    def date_ok(self, value: str) -> bool:
        """A date is grounded only as precisely as the source gives it: 2019-03 needs March 2019, not just 2019."""
        if not value:
            return True
        m = re.fullmatch(r"((?:19|20)\d\d)(?:-(\d\d)(?:-(\d\d))?)?", value)
        if not m:
            return False
        if not m[2]:
            return bool(re.search(rf"(?<!\d){m[1]}(?!\d)", self.normalized))
        return (int(m[1]), int(m[2]), int(m[3] or 0)) in self.dates

    def country_ok(self, name: str) -> bool:
        """The country, another name for it or its nationality is in the source ("Kenyan citizens" for Kenya)."""
        n = _plain(name)
        same = next(([c, *a] for c, a in _COUNTRIES.items() if n in {_plain(x) for x in (c, *a)}), [name])
        names = {_plain(x) for x in same} - {""}
        text = self.plain
        # "South Sudan" does not state Sudan: longer names of other countries are taken out first.
        for c, a in _COUNTRIES.items():
            for other in (_plain(x) for x in (c, *a)):
                if other not in names and any(f" {x} " in f" {other} " for x in names):
                    text = text.replace(f" {other} ", "  ")
        for x in names:
            if len(x) <= 3:  # "US" is a country, "contact us" is not
                if re.search(rf"(?<!\w){'[.]?'.join(x.upper().replace(' ', ''))}(?!\w)", self.raw):
                    return True
            elif f" {x} " in text or f" {x}s " in text:
                return True
        return False


def clean_date(value: str) -> str:
    """Keep dates in the app's format: YYYY or YYYY-MM (anything else becomes empty)."""
    value = value.strip()
    if re.fullmatch(r"(19|20)\d\d(-(0[1-9]|1[0-2]))?", value):
        return value
    return ""
