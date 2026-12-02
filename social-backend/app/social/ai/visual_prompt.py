from __future__ import annotations

import re

_PLATFORM_LABEL_RE = re.compile(
    r"^(linkedin|facebook|instagram|twitter|x|threads|pinterest)\s*:\s*\n+",
    re.I | re.M,
)


def strip_platform_labels(caption: str) -> str:
    return _PLATFORM_LABEL_RE.sub("", caption or "").strip()


def compact_context(value: str | None, budget: int) -> str:
    text = " ".join((value or "").split())
    if len(text) <= budget:
        return text
    sentences = re.split(r"(?<=[.!?;])\s+|\n+", value or "")
    constraints = [" ".join(sentence.split()) for sentence in sentences if re.search(r"\b(no|not|never|avoid|only|must|without|keep|do not)\b", sentence, re.I)]
    tail_budget = min(budget // 3, 600)
    constraint_budget = budget // 3
    selected = " ".join(constraints)
    if len(selected) > constraint_budget:
        selected = selected[:constraint_budget // 2] + " … " + selected[-constraint_budget // 2:]
    middle = f" Constraints: {selected}" if selected else ""
    head_budget = budget - tail_budget - len(middle) - 6
    return text[:head_budget] + " … " + text[-tail_budget:] + middle