"""Bank statement parsing: PDF / CSV / XLSX / XLS bytes -> normalized transactions.

Parsing is deterministic first (table header detection); the AI is only a fallback for statements
whose layout has no recognizable table. Nothing here touches the database.
"""

from __future__ import annotations

import csv
import hashlib
import io
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from html.parser import HTMLParser
from typing import Any, Iterable, Optional

MAX_FILE_BYTES = 15 * 1024 * 1024
MAX_ROWS = 20_000

CATEGORIES = [
    "Income",
    "Refunds",
    "Transfers",
    "Self Transfer",
    "Credit Card Payment",
    "Food & Dining",
    "Groceries",
    "Shopping",
    "Transport",
    "Fuel",
    "Bills & Utilities",
    "Rent",
    "EMI & Loans",
    "Investments",
    "Insurance",
    "Health",
    "Entertainment",
    "Subscriptions",
    "Travel",
    "Education",
    "Cash Withdrawal",
    "Fees & Charges",
    "Other",
]
# Money moving between the user's own accounts; counting it would double income and spend.
NEUTRAL_CATEGORIES = {"Self Transfer", "Credit Card Payment"}


class StatementError(Exception):
    """A user-facing parsing problem. ``code`` lets the app react (e.g. ask for a password)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class ParsedTransaction:
    date: str
    description: str
    amount: float
    direction: str  # "debit" | "credit"
    balance: Optional[float] = None
    reference: Optional[str] = None
    category: Optional[str] = None
    merchant: Optional[str] = None
    categorized_by: Optional[str] = None


@dataclass
class ParseResult:
    kind: str
    transactions: list[ParsedTransaction] = field(default_factory=list)
    skipped_rows: int = 0
    opening_balance: Optional[float] = None
    closing_balance: Optional[float] = None
    text_for_ai: Optional[str] = None


# ── File type detection and raw extraction ───────────────────────────────────


def detect_kind(data: bytes, filename: str = "") -> str:
    head = data[:8]
    name = filename.lower()
    if head.startswith(b"%PDF"):
        return "pdf"
    if head.startswith(b"PK"):
        return "xlsx"
    if head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return "xls"
    sample = data[:4096].lstrip().lower()
    if sample.startswith(b"<") and (b"<table" in data[:200_000].lower()):
        return "html"
    if name.endswith((".csv", ".txt", ".tsv")) or _looks_like_text(data):
        return "csv"
    raise StatementError("unsupported_file", "Upload a PDF, CSV or Excel statement downloaded from your bank.")


def _looks_like_text(data: bytes) -> bool:
    sample = data[:4096]
    if not sample:
        return False
    return sum(1 for byte in sample if byte < 9 or 13 < byte < 32) / len(sample) < 0.01


def _decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-16", "cp1252", "latin-1"):
        try:
            text = data.decode(encoding)
        except UnicodeDecodeError:
            continue
        if encoding == "utf-16" and "\x00" in text:
            continue
        return text
    return data.decode("latin-1", errors="replace")


def _csv_rows(data: bytes) -> list[list[Any]]:
    text = _decode(data)
    sample = text[:20_000]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        delimiter = dialect.delimiter
    except csv.Error:
        delimiter = max(",;\t|", key=sample.count)
    return [row for row in csv.reader(io.StringIO(text), delimiter=delimiter)][:MAX_ROWS]


def _xlsx_rows(data: bytes) -> list[list[Any]]:
    import openpyxl

    try:
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:  # zipfile.BadZipFile, InvalidFileException, encrypted workbooks
        raise StatementError("unreadable_file", "This Excel file could not be opened. Download it again from your bank.") from exc
    rows: list[list[Any]] = []
    for sheet in book.worksheets:
        for row in sheet.iter_rows(values_only=True):
            rows.append(list(row))
            if len(rows) >= MAX_ROWS:
                return rows
    return rows


def _xls_rows(data: bytes) -> list[list[Any]]:
    import xlrd

    try:
        book = xlrd.open_workbook(file_contents=data)
    except Exception as exc:
        raise StatementError("unreadable_file", "This Excel file could not be opened. Download it again from your bank.") from exc
    rows: list[list[Any]] = []
    for sheet in book.sheets():
        for index in range(sheet.nrows):
            row: list[Any] = []
            for cell in sheet.row(index):
                if cell.ctype == xlrd.XL_CELL_DATE:
                    try:
                        row.append(xlrd.xldate_as_datetime(cell.value, book.datemode))
                        continue
                    except Exception:
                        pass
                row.append(cell.value)
            rows.append(row)
            if len(rows) >= MAX_ROWS:
                return rows
    return rows


class _TableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.rows: list[list[str]] = []
        self._row: Optional[list[str]] = None
        self._cell: Optional[list[str]] = None

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        if tag == "tr":
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = []

    def handle_endtag(self, tag: str) -> None:
        if tag in ("td", "th") and self._row is not None and self._cell is not None:
            self._row.append(" ".join("".join(self._cell).split()))
            self._cell = None
        elif tag == "tr" and self._row is not None:
            if any(self._row):
                self.rows.append(self._row)
            self._row = None

    def handle_data(self, data: str) -> None:
        if self._cell is not None:
            self._cell.append(data)


def _html_rows(data: bytes) -> list[list[Any]]:
    parser = _TableParser()
    parser.feed(_decode(data))
    return parser.rows[:MAX_ROWS]


def _password_error(exc: BaseException) -> bool:
    seen: set[int] = set()
    current: Optional[BaseException] = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        name = type(current).__name__.lower()
        if "password" in name or "password" in str(current).lower():
            return True
        current = current.__cause__ or current.__context__ or (current.args[0] if current.args and isinstance(current.args[0], BaseException) else None)
    return False


_PASSWORD_REQUIRED = "This statement is password protected. Enter its password to continue."
_PASSWORD_INCORRECT = "That password didn't open the statement. Check it and try again."
# Excel's built-in key for workbooks that are only write-protected; they open without asking.
_EXCEL_DEFAULT_PASSWORD = "VelvetSweatshop"


def _decrypt_office(data: bytes, password: Optional[str]) -> bytes:
    """Opens a password-protected Excel file (an encrypted XLSX or XLS); other files come back unchanged."""
    import msoffcrypto
    from msoffcrypto.exceptions import FileFormatError

    try:
        office = msoffcrypto.OfficeFile(io.BytesIO(data))
        if not office.is_encrypted():
            return data
    except (FileFormatError, ValueError, OSError):
        return data
    for candidate in (_EXCEL_DEFAULT_PASSWORD, password):
        if not candidate:
            continue
        try:
            office = msoffcrypto.OfficeFile(io.BytesIO(data))
            office.load_key(password=candidate, verify_password=True)
            out = io.BytesIO()
            office.decrypt(out)
            return out.getvalue()
        except Exception:
            continue
    if password:
        raise StatementError("password_incorrect", _PASSWORD_INCORRECT)
    raise StatementError("password_required", _PASSWORD_REQUIRED)


def _pdf_content(data: bytes, password: Optional[str]) -> tuple[list[list[Any]], list[list[list[Any]]], str]:
    """Returns (all table rows, word-positioned line rows per page, plain text)."""
    import pdfplumber

    try:
        pdf = pdfplumber.open(io.BytesIO(data), password=password or "")
    except Exception as exc:
        if _password_error(exc):
            if password:
                raise StatementError("password_incorrect", _PASSWORD_INCORRECT) from exc
            raise StatementError("password_required", _PASSWORD_REQUIRED) from exc
        raise StatementError("unreadable_file", "This PDF could not be read. Download the statement again from your bank.") from exc

    table_rows: list[list[Any]] = []
    line_pages: list[list[list[Any]]] = []
    texts: list[str] = []
    with pdf:
        try:
            pages = pdf.pages
        except Exception as exc:
            if _password_error(exc):
                raise StatementError("password_required", _PASSWORD_REQUIRED) from exc
            raise StatementError("unreadable_file", "This PDF could not be read. Download the statement again from your bank.") from exc
        if len(pages) > 200:
            raise StatementError("too_large", "This statement has more than 200 pages. Upload a shorter period.")
        for page in pages:
            for settings in ({}, {"vertical_strategy": "text", "horizontal_strategy": "text"}):
                try:
                    tables = page.extract_tables(settings) if settings else page.extract_tables()
                except Exception:
                    tables = []
                if tables and any(len(table) > 1 for table in tables):
                    for table in tables:
                        table_rows.extend(table)
                    break
            text = page.extract_text() or ""
            texts.append(text)
            line_pages.append(_page_lines(page))
            if len(table_rows) >= MAX_ROWS:
                break
    return table_rows, line_pages, "\n".join(texts)


def _page_lines(page: Any) -> list[list[Any]]:
    """Groups words into visual lines so text-only PDFs can still be read row by row."""
    try:
        words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
    except Exception:
        return []
    lines: list[list[dict]] = []
    for word in sorted(words, key=lambda w: (round(w["top"]), w["x0"])):
        if lines and abs(lines[-1][0]["top"] - word["top"]) < 3:
            lines[-1].append(word)
        else:
            lines.append([word])
    return [[word["text"] for word in sorted(line, key=lambda w: w["x0"])] for line in lines]


# ── Value parsing ────────────────────────────────────────────────────────────

_DATE_FORMATS = (
    "%d/%m/%Y", "%d/%m/%y", "%d-%m-%Y", "%d-%m-%y", "%d.%m.%Y", "%d.%m.%y",
    "%d %b %Y", "%d %b %y", "%d-%b-%Y", "%d-%b-%y", "%d/%b/%Y", "%d/%b/%y", "%d %B %Y", "%d-%B-%Y",
    "%Y-%m-%d", "%Y/%m/%d", "%b %d, %Y", "%B %d, %Y", "%d%b%Y", "%d %b, %Y",
)
_DATE_TOKEN = re.compile(
    r"^(\d{1,2}[/\-. ](\d{1,2}|[A-Za-z]{3,9})[/\-. ,]{1,2}\d{2,4}|\d{4}[-/]\d{1,2}[-/]\d{1,2}|[A-Za-z]{3,9} \d{1,2}, \d{4})"
)


def parse_date(value: Any) -> Optional[str]:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (int, float)) and 20000 < float(value) < 80000:
        return (datetime(1899, 12, 30) + timedelta(days=float(value))).date().isoformat()
    text = " ".join(str(value).replace("\n", " ").split())
    match = _DATE_TOKEN.match(text)
    if not match:
        return None
    token = match.group(0).strip().rstrip(",")
    for fmt in _DATE_FORMATS:
        try:
            parsed = datetime.strptime(token, fmt).date()
        except ValueError:
            continue
        if 1990 <= parsed.year <= 2100:
            return parsed.isoformat()
    return None


_AMOUNT_CLEAN = re.compile(r"[₹$€£,\s]|INR|Rs\.?", re.IGNORECASE)


def parse_amount(value: Any) -> tuple[Optional[float], Optional[str]]:
    """Returns (absolute amount, direction hint from a sign or Dr/Cr suffix)."""
    if value is None or value == "":
        return None, None
    if isinstance(value, bool):
        return None, None
    if isinstance(value, (int, float)):
        number = float(value)
        return (abs(number), "debit" if number < 0 else None) if number != 0 else (0.0, None)
    text = str(value).strip()
    if not text or text in {"-", "--", "—"}:
        return None, None
    hint: Optional[str] = None
    lowered = text.lower()
    if re.search(r"\bcr\.?$|\(cr\)$|cr$", lowered):
        hint = "credit"
    elif re.search(r"\bdr\.?$|\(dr\)$|dr$|db$", lowered):
        hint = "debit"
    text = re.sub(r"\(?(cr|dr|db)\)?\.?$", "", text, flags=re.IGNORECASE).strip()
    negative = text.startswith("-") or text.endswith("-") or (text.startswith("(") and text.endswith(")"))
    cleaned = _AMOUNT_CLEAN.sub("", text).strip("()+-")
    if not re.fullmatch(r"\d+(\.\d{1,4})?", cleaned):
        return None, None
    number = float(cleaned)
    if negative and hint is None:
        hint = "debit"
    return number, hint


def _cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return " ".join(str(value).replace("\n", " ").split())


# ── Header detection and row mapping ────────────────────────────────────────

_ROLE_KEYWORDS: dict[str, tuple[str, ...]] = {
    "date": ("txn date", "transaction date", "tran date", "trans date", "posting date", "date"),
    "value_date": ("value date", "value dt"),
    "description": ("narration", "description", "particulars", "transaction details", "details", "remarks", "transaction remarks", "merchant"),
    "debit": ("withdrawal amt", "withdrawal amount", "withdrawals", "withdrawal", "debit amount", "debit amt", "debits", "debit", "dr amount", "paid out", "money out"),
    "credit": ("deposit amt", "deposit amount", "deposits", "deposit", "credit amount", "credit amt", "credits", "credit", "cr amount", "paid in", "money in"),
    "amount": ("transaction amount", "txn amount", "amount (inr)", "amount(inr)", "amount (rs)", "amount"),
    "type": ("dr/cr", "cr/dr", "dr / cr", "debit/credit", "txn type", "transaction type", "type"),
    "balance": ("closing balance", "running balance", "available balance", "balance (inr)", "balance"),
    "reference": ("chq./ref.no.", "chq/ref no", "ref no", "reference no", "cheque no", "chq no", "ref no./cheque no.", "reference", "utr"),
}


def _match_role(text: str) -> Optional[str]:
    cleaned = re.sub(r"[^a-z/(). ]", " ", text.lower())
    cleaned = " ".join(cleaned.split())
    if not cleaned or len(cleaned) > 40:
        return None
    for role in ("value_date", "date", "balance", "debit", "credit", "type", "amount", "description", "reference"):
        for keyword in _ROLE_KEYWORDS[role]:
            if cleaned == keyword or cleaned.startswith(keyword + " ") or cleaned.endswith(" " + keyword) or (len(keyword) > 4 and keyword in cleaned):
                if role == "date" and "value" in cleaned:
                    return "value_date"
                return role
    return None


def find_header(rows: list[list[Any]]) -> Optional[tuple[int, dict[str, int]]]:
    for index, row in enumerate(rows[:200]):
        mapping: dict[str, int] = {}
        for column, value in enumerate(row):
            role = _match_role(_cell(value))
            if role and role not in mapping:
                mapping[role] = column
        if "date" not in mapping and "value_date" in mapping:
            mapping["date"] = mapping.pop("value_date")
        has_money = ("debit" in mapping and "credit" in mapping) or "amount" in mapping
        if "date" in mapping and has_money and ("description" in mapping or len(mapping) >= 4):
            return index, mapping
    return None


def _is_header_like(row: list[Any], mapping: dict[str, int]) -> bool:
    date_cell = _cell(row[mapping["date"]]) if mapping["date"] < len(row) else ""
    return _match_role(date_cell) in ("date", "value_date")


def _direction_from_words(description: str, account_type: str) -> str:
    """Last-resort direction when neither the columns, a sign nor the running balance tell."""
    lowered = description.lower()
    if account_type == "credit_card":
        return "credit" if "payment" in lowered or "refund" in lowered else "debit"
    credit_words = ("salary", "credit", "refund", "interest", "deposit", "by transfer", "neft cr", "imps cr", "upi/cr", "dep tfr")
    return "credit" if any(word in lowered for word in credit_words) else "debit"


_BLANK_CELLS = {"", "-", "--", "—", "na", "n/a", "nil"}


def infer_columns(rows: list[list[Any]]) -> Optional[dict[str, int]]:
    """Column roles worked out from the values, for tables whose header row didn't come through (e.g. SBI PDFs)."""
    sample = [row for row in rows[:600] if row and any(len(_cell(value)) <= 24 and parse_date(_cell(value)) for value in row)]
    if len(sample) < 2:
        return None
    dates: list[int] = []
    money: list[int] = []
    text: list[tuple[float, int]] = []
    for column in range(max(len(row) for row in sample)):
        values = [_cell(row[column]) for row in sample if column < len(row)]
        values = [value for value in values if value.lower() not in _BLANK_CELLS]
        if not values:
            continue
        if sum(1 for value in values if len(value) <= 24 and parse_date(value)) >= 0.8 * len(values):
            dates.append(column)
        elif sum(1 for value in values if parse_amount(value)[0] is not None) >= 0.9 * len(values):
            money.append(column)
        else:
            text.append((sum(len(value) for value in values) / len(values), column))
    if not dates or len(money) < 2 or not text:
        return None
    mapping = {"date": dates[0], "description": max(text)[1]}
    if len(dates) > 1:
        mapping["value_date"] = dates[1]
    references = [column for _, column in text if column != mapping["description"]]
    if references:
        mapping["reference"] = references[0]
    if len(money) >= 3:
        mapping.update(debit=money[-3], credit=money[-2], balance=money[-1])
    else:
        mapping.update(amount=money[-2], balance=money[-1])
    return mapping


def balance_consistency(result: ParseResult) -> Optional[float]:
    """Share of consecutive rows where previous balance ± amount equals the new balance; None when too few balances."""
    checked = matched = 0
    previous: Optional[float] = None
    for txn in result.transactions:
        if txn.balance is None:
            previous = None
            continue
        if previous is not None:
            checked += 1
            expected = previous + (txn.amount if txn.direction == "credit" else -txn.amount)
            matched += abs(expected - txn.balance) < 0.011
        previous = txn.balance
    return matched / checked if checked >= 3 else None


def best_result(candidates: list[ParseResult]) -> ParseResult:
    """The first candidate with transactions, unless a later one keeps the running balance clearly more consistent."""
    scored = [(candidate, balance_consistency(candidate)) for candidate in candidates if candidate.transactions]
    if not scored:
        return candidates[0]
    best, best_score = scored[0]
    for candidate, score in scored[1:]:
        if score is not None and (best_score is None or score > best_score + 0.05):
            best, best_score = candidate, score
    return best


def table_to_transactions(rows: list[list[Any]], *, account_type: str = "savings") -> ParseResult:
    """Reads a table by its header row, falling back to (or improving on it with) columns inferred from the values."""
    candidates = [rows_to_transactions(rows, account_type=account_type)]
    inferred = infer_columns(rows)
    if inferred:
        candidates.append(rows_to_transactions(rows, account_type=account_type, mapping=inferred))
        if "debit" in inferred:
            swapped = {**inferred, "debit": inferred["credit"], "credit": inferred["debit"]}
            candidates.append(rows_to_transactions(rows, account_type=account_type, mapping=swapped))
    return best_result(candidates)


def rows_to_transactions(rows: list[list[Any]], *, account_type: str = "savings", mapping: Optional[dict[str, int]] = None) -> ParseResult:
    if mapping is None:
        header = find_header(rows)
        if not header:
            return ParseResult(kind="table")
        start, mapping = header
    else:
        start = -1
    result = ParseResult(kind="table")
    get = lambda row, role: row[mapping[role]] if role in mapping and mapping[role] < len(row) else None
    previous_balance: Optional[float] = None
    last: Optional[ParsedTransaction] = None

    for row in rows[start + 1:]:
        if not row or not any(_cell(value) for value in row):
            continue
        if _is_header_like(row, mapping):
            continue
        txn_date = parse_date(get(row, "date")) or parse_date(get(row, "value_date"))
        description = _cell(get(row, "description")) if "description" in mapping else ""
        if not txn_date:
            # Wrapped narration lines in PDFs arrive as rows with only a description.
            amounts_present = any(parse_amount(get(row, role))[0] for role in ("debit", "credit", "amount"))
            if last is not None and description and not amounts_present and len(last.description) < 400:
                last.description = f"{last.description} {description}".strip()
            elif description.lower().startswith("opening balance"):
                result.opening_balance = parse_amount(get(row, "balance"))[0]
            continue

        balance, balance_hint = parse_amount(get(row, "balance"))
        if balance is not None and balance_hint == "debit":
            balance = -balance
        amount: Optional[float] = None
        direction: Optional[str] = None
        if "debit" in mapping or "credit" in mapping:
            debit, _ = parse_amount(get(row, "debit"))
            credit, _ = parse_amount(get(row, "credit"))
            if debit:
                amount, direction = debit, "debit"
            elif credit:
                amount, direction = credit, "credit"
        if amount is None and "amount" in mapping:
            amount, hint = parse_amount(get(row, "amount"))
            type_cell = _cell(get(row, "type")).lower()
            if type_cell.startswith(("cr", "credit", "c")) and not type_cell.startswith("chq"):
                direction = "credit"
            elif type_cell.startswith(("dr", "debit", "d", "db")):
                direction = "debit"
            elif hint:
                direction = hint
            elif amount is not None and balance is not None and previous_balance is not None:
                direction = "credit" if balance > previous_balance else "debit"
            elif amount is not None:
                direction = _direction_from_words(description, account_type)
        if not amount or direction is None:
            if description.lower().startswith("opening balance") and balance is not None:
                result.opening_balance = balance
            else:
                result.skipped_rows += 1
            continue
        reference = _cell(get(row, "reference"))
        reference = None if reference.lower() in _BLANK_CELLS else reference
        last = ParsedTransaction(
            date=txn_date,
            description=description or "Transaction",
            amount=round(amount, 2),
            direction=direction,
            balance=balance,
            reference=reference[:64] if reference else None,
        )
        result.transactions.append(last)
        if balance is not None:
            previous_balance = balance
            result.closing_balance = balance
    return result


_AMOUNT_TOKEN = re.compile(r"^-?[₹]?\(?\d{1,3}(,\d{2,3})*(\.\d{1,2})?\)?(\s?(Cr|Dr|CR|DR))?$|^-?\d+\.\d{2}(\s?(Cr|Dr|CR|DR))?$")


def lines_to_transactions(line_pages: list[list[list[Any]]], *, account_type: str = "savings") -> ParseResult:
    """Text-only PDFs: a line that starts with a date and ends with amounts is a transaction."""
    result = ParseResult(kind="lines")
    previous_balance: Optional[float] = None
    last: Optional[ParsedTransaction] = None
    for lines in line_pages:
        for words in lines:
            line = " ".join(words)
            txn_date = parse_date(line)
            tokens = line.split()
            amounts: list[tuple[float, Optional[str]]] = []
            while tokens and (_AMOUNT_TOKEN.match(tokens[-1]) or tokens[-1].upper() in ("CR", "DR")):
                token = tokens.pop()
                if token.upper() in ("CR", "DR") and tokens:
                    token = f"{tokens.pop()} {token}"
                value, hint = parse_amount(token)
                if value is not None:
                    amounts.insert(0, (value, hint))
            if not txn_date:
                if last is not None and line and not amounts and len(last.description) < 400 and not re.search(r"page \d|statement|balance|total", line, re.I):
                    last.description = f"{last.description} {line}".strip()
                continue
            if not amounts:
                continue
            match = _DATE_TOKEN.match(line)
            rest = line[match.end():] if match else line
            for value, _ in amounts:
                rest = rest.replace(f"{value:,.2f}", "")
            description = " ".join(word for word in rest.split() if not _AMOUNT_TOKEN.match(word) and not parse_date(word))
            balance: Optional[float] = None
            amount, hint = amounts[0]
            if len(amounts) >= 2:
                amount, hint = amounts[-2]
                balance = amounts[-1][0]
            direction = hint
            if direction is None and balance is not None and previous_balance is not None:
                direction = "credit" if balance > previous_balance + 0.004 else "debit"
            if direction is None:
                direction = _direction_from_words(description, account_type)
            if not amount:
                continue
            last = ParsedTransaction(date=txn_date, description=description or "Transaction", amount=round(amount, 2), direction=direction, balance=balance)
            result.transactions.append(last)
            if balance is not None:
                previous_balance = balance
                result.closing_balance = balance
    return result


def parse_statement(data: bytes, filename: str, *, password: Optional[str] = None, account_type: str = "savings") -> ParseResult:
    if not data:
        raise StatementError("empty_file", "The file is empty.")
    if len(data) > MAX_FILE_BYTES:
        raise StatementError("too_large", "Statements must be smaller than 15 MB.")
    kind = detect_kind(data, filename)
    if kind == "pdf":
        table_rows, line_pages, text = _pdf_content(data, password)
        result = best_result([
            table_to_transactions(table_rows, account_type=account_type),
            lines_to_transactions(line_pages, account_type=account_type),
        ])
        result.kind = "pdf"
        if not result.transactions:
            if len(text.strip()) < 40:
                raise StatementError("scanned_pdf", "This PDF looks like a scanned image. Download the digital statement from your bank's website or app.")
            result.text_for_ai = text[:120_000]
        return result
    if kind == "xls":
        data = _decrypt_office(data, password)
        kind = detect_kind(data, filename)
    rows = {"xlsx": _xlsx_rows, "xls": _xls_rows, "html": _html_rows, "csv": _csv_rows}[kind](data)
    result = table_to_transactions(rows, account_type=account_type)
    result.kind = kind
    if not result.transactions:
        result.text_for_ai = "\n".join(" | ".join(_cell(value) for value in row) for row in rows if any(_cell(v) for v in row))[:120_000]
    return result


# ── Categorization ───────────────────────────────────────────────────────────

_DEBIT_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("Credit Card Payment", ("credit card payment", "cc payment", "card payment", "ccpay", "cred club", "billdesk-cc", "cc bill", "creditcard")),
    ("Cash Withdrawal", ("atm wdl", "atm cash", "cash wdl", "cash withdrawal", "nwd-", "atw-", "atm-", " atm ", "cash wd")),
    ("Fees & Charges", ("charges", "chrg", "chgs", "gst on", "annual fee", "penalty", "late fee", "sms alert", "min bal", "service charge", "dcardfee", "amc ")),
    ("EMI & Loans", ("emi", "loan", "bajaj fin", "home fin", "lending")),
    ("Investments", ("zerodha", "groww", "upstox", "mutual fund", "mutualfund", " sip", "ppf", "nps ", "indmoney", "kuvera", "smallcase", "etmoney", "angel one", "iccl", "bse ltd", "nse clearing", "clearing corp")),
    ("Insurance", ("insurance", "lic of india", " lic ", "policybazaar", "hdfc life", "icici pru", "star health", "acko", "go digit", "tata aig", "max life", "bajaj allianz")),
    ("Rent", ("rent", "nobroker", "housing.com")),
    ("Subscriptions", ("netflix", "spotify", "hotstar", "jiocinema", "prime video", "primevideo", "youtube", "apple.com", "itunes", "google play", "googleplay", "icloud", "openai", "chatgpt", "microsoft", "adobe", "linkedin", "sonyliv", "zee5", "audible", "notion", "github")),
    ("Food & Dining", ("swiggy", "zomato", "restaurant", "cafe", "eatclub", "domino", "pizza", "mcdonald", "kfc", "starbucks", "burger", "dunkin", "haldiram", "chaayos", "faasos", "box8", "biryani", "eatsure", "bakery")),
    ("Groceries", ("bigbasket", "blinkit", "zepto", "instamart", "dmart", "avenue supermart", "grofers", "jiomart", "more retail", "reliance fresh", "nature s basket", "spencer", "ratnadeep", "supermarket", "kirana", "milkbasket", "country delight")),
    ("Shopping", ("amazon", "amzn", "flipkart", "myntra", "ajio", "meesho", "nykaa", "tatacliq", "tata cliq", "croma", "reliance digital", "decathlon", "ikea", "lenskart", "firstcry", "pepperfry", "shoppers stop", "lifestyle", "westside", "trends")),
    ("Transport", ("uber", "ola ", "olacabs", "ola cabs", "rapido", "metro", "fastag", "parking", "namma yatri", "bluesmart", "yulu", "bounce", "toll")),
    ("Fuel", ("petrol", "fuel", "hpcl", "bpcl", "iocl", "indian oil", "indianoil", "shell", "bharat petroleum", "hp pay", "filling station")),
    ("Bills & Utilities", ("electricity", "bescom", "tneb", "tangedco", "msedcl", "adani elec", "tata power", "bses", "water bill", "gas bill", "indane", "hp gas", "bharat gas", "airtel", "jio", "vodafone", "vi prepaid", "bsnl", "act fibernet", "broadband", "recharge", "postpaid", "dth", "tata play", "tatasky", "bill pay", "billpay", "bbps")),
    ("Health", ("pharmacy", "apollo", "1mg", "pharmeasy", "netmeds", "hospital", "clinic", "medplus", "practo", "diagnostic", "healthcare", "cult.fit", "cultfit", "dental", "lab ")),
    ("Entertainment", ("bookmyshow", "pvr", "inox", "steam", "playstation", "xbox", "district", "paytm insider", "cinepolis")),
    ("Travel", ("makemytrip", "goibibo", "cleartrip", "irctc", "indigo", "air india", "vistara", "akasa", "spicejet", "oyo", "airbnb", "booking.com", "redbus", "ixigo", "agoda", "yatra", "treebo", "fabhotel")),
    ("Education", ("udemy", "coursera", "byju", "unacademy", "school", "college", "university", "tuition", "upgrad", "scaler", "simplilearn", "exam fee")),
    ("Self Transfer", ("self transfer", "to self", "own account", "own a/c", "sweep", "fd booking", "to fd")),
]
_CREDIT_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("Income", ("salary", "sal cr", "salary credit", "payroll", "stipend", "int.pd", "interest paid", "int pd", "interest credit", "credit interest", "dividend", "int.coll", "sb int")),
    ("Refunds", ("refund", "reversal", "rev-", "cashback", "chargeback", "return")),
    ("Self Transfer", ("self transfer", "from self", "own account", "own a/c", "sweep", "fd closure", "fd maturity", "from fd")),
    ("Credit Card Payment", ("payment received", "payment thank you", "bbps payment", "online payment", "autopay")),
]
_FIXED_MERCHANTS = {"Cash Withdrawal": "ATM withdrawal", "Fees & Charges": "Bank charges"}
_STOP_WORDS = {
    "upi", "dr", "cr", "neft", "imps", "rtgs", "p2m", "p2a", "pos", "ecom", "ach", "nach", "mb", "ib", "ft", "txn", "trf",
    "to", "from", "by", "transfer", "payment", "paid", "via", "ref", "no", "inr", "rs", "the", "ltd", "pvt", "private", "limited",
    "india", "bank", "yesb", "hdfc", "icic", "sbin", "utib", "kkbk", "paytm", "ybl", "okaxis", "oksbi", "okhdfcbank", "okicici", "axl", "ibl",
}


def _normalize_text(text: str) -> str:
    return f" {' '.join(re.sub(r'[^a-z0-9.&]+', ' ', text.lower()).split())} "


def _compile_rules(rules: list[tuple[str, tuple[str, ...]]]) -> list[tuple[str, list[tuple[str, re.Pattern[str]]]]]:
    compiled = []
    for category, keywords in rules:
        patterns = []
        for keyword in keywords:
            # Keywords padded with spaces must match exactly; others match at the start of a word.
            if keyword.strip() != keyword:
                patterns.append((keyword, re.compile(re.escape(keyword))))
            else:
                core = _normalize_text(keyword).strip()
                end = r"(?![a-z])" if len(core) <= 4 else ""
                patterns.append((keyword, re.compile(r"(?<![a-z0-9])" + re.escape(core) + end)))
        compiled.append((category, patterns))
    return compiled


_DEBIT_PATTERNS = _compile_rules(_DEBIT_RULES)
_CREDIT_PATTERNS = _compile_rules(_CREDIT_RULES)


def guess_merchant(description: str) -> str:
    text = re.sub(r"[A-Za-z0-9._]+@[A-Za-z0-9._]+", " ", description)
    tokens = re.split(r"[/\-|*_:,]+|\s+", text)
    words: list[str] = []
    for token in tokens:
        cleaned = re.sub(r"[^A-Za-z&.' ]", "", token).strip(" .'")
        if len(cleaned) < 3 or cleaned.lower() in _STOP_WORDS or re.search(r"x{3,}", cleaned, re.I) or (token and sum(c.isdigit() for c in token) > len(token) / 3):
            if words:
                break
            continue
        words.append(cleaned)
        if len(words) >= 3:
            break
    if not words:
        return "Unknown"
    return " ".join(word.capitalize() if word.isupper() or word.islower() else word for word in words)[:60]


def rule_category(description: str, direction: str) -> tuple[Optional[str], Optional[str]]:
    """Returns (category, merchant) for well-known merchants; (None, None) when unsure."""
    text = _normalize_text(description)
    for category, patterns in (_DEBIT_PATTERNS if direction == "debit" else _CREDIT_PATTERNS):
        for keyword, pattern in patterns:
            if pattern.search(text):
                if category in _FIXED_MERCHANTS:
                    return category, _FIXED_MERCHANTS[category]
                if category in ("Income", "Refunds", "Self Transfer", "Credit Card Payment", "EMI & Loans", "Rent"):
                    return category, None
                return category, keyword.strip().strip("-.").title()
    return None, None


def categorize(transactions: Iterable[ParsedTransaction]) -> list[ParsedTransaction]:
    pending: list[ParsedTransaction] = []
    for txn in transactions:
        category, merchant = rule_category(txn.description, txn.direction)
        txn.merchant = merchant or guess_merchant(txn.description)
        if category:
            txn.category = category
            txn.categorized_by = "rules"
        else:
            pending.append(txn)
    return pending


def fingerprint(account_id: str, txn: ParsedTransaction, ordinal: int) -> str:
    description = " ".join(txn.description.lower().split())[:120]
    balance = "" if txn.balance is None else f"{txn.balance:.2f}"
    raw = f"{account_id}|{txn.date}|{txn.direction}|{txn.amount:.2f}|{description}|{balance}|{ordinal if not balance else 0}"
    return hashlib.sha256(raw.encode()).hexdigest()[:40]
