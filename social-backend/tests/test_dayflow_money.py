from __future__ import annotations

import io
import json
from datetime import date, timedelta
from types import SimpleNamespace

import pytest

from app.core.config import settings
from app.core.mongo_utils import new_id, utcnow
from app.core.security import create_access_token
from app.dayflow.statements import (
    StatementError,
    categorize,
    guess_merchant,
    parse_amount,
    parse_date,
    parse_statement,
    rule_category,
    table_to_transactions,
)

API = settings.api_v1_prefix


class FakeLLM:
    def __init__(self, replies: list[str]) -> None:
        self.replies = list(replies)
        self.calls: list[dict] = []
        self.chat = SimpleNamespace(completions=self)

    def create(self, **kwargs):
        self.calls.append(kwargs)
        content = self.replies.pop(0) if self.replies else "{}"
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])


def _user(db, email: str) -> dict:
    user = {"id": new_id(), "email": email, "password_hash": "x", "full_name": "Asha", "is_active": True,
            "is_platform_admin": False, "created_at": utcnow(), "updated_at": utcnow()}
    db["users"].insert_one(dict(user))
    return {"user": user, "headers": {"Authorization": f"Bearer {create_access_token(subject=user['id'])}"}}


@pytest.fixture()
def asha(db):
    return _user(db, "asha@example.com")


@pytest.fixture()
def ravi(db):
    return _user(db, "ravi@example.com")


@pytest.fixture()
def no_ai(monkeypatch):
    import app.dayflow.ai as ai

    def unavailable():
        raise RuntimeError("AWS credentials are not configured")

    monkeypatch.setattr(ai, "_llm_client", unavailable)


def make_pdf(lines: list[tuple[int, int, str]]) -> bytes:
    """Minimal one-page PDF with each (x, y, text) drawn in Helvetica 9pt."""
    ops = ["BT /F1 9 Tf"]
    for x, y, text in lines:
        safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        ops.append(f"1 0 0 1 {x} {y} Tm ({safe}) Tj")
    ops.append("ET")
    stream = "\n".join(ops).encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for offset in offsets:
        out += f"{offset:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def statement_pdf() -> bytes:
    rows = [
        ("Date", "Narration", "Withdrawal", "Deposit", "Balance"),
        ("01/12/2026", "UPI-ZOMATO-zomato@hdfc", "350.00", "", "9,650.00"),
        ("02/12/2026", "NEFT SALARY DEC ACME", "", "50,000.00", "59,650.00"),
        ("03/12/2026", "NETFLIX.COM SUBSCRIPTION", "649.00", "", "59,001.00"),
        ("04/12/2026", "UPI-KIRAN KUMAR-kiran@ybl", "2,000.00", "", "57,001.00"),
    ]
    lines = []
    for index, row in enumerate(rows):
        for x, text in zip((40, 110, 330, 410, 490), row):
            if text:
                lines.append((x, 700 - index * 18, text))
    return make_pdf(lines)


HDFC_CSV = b"""HDFC BANK Ltd.,,,,,,
Statement of account,,,,,,
Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/12/26,UPI-SWIGGY-swiggy@icici-ICIC0000001-433512345678-Order,0000433512345678,01/12/26,452.00,,"1,20,548.00"
02/12/26,NEFT CR-ACME TECHNOLOGIES PVT LTD-SALARY DEC,N123,02/12/26,,"85,000.00","2,05,548.00"
03/12/26,UPI-RAHUL SHARMA-rahul@okaxis-dinner split,0000433,03/12/26,"1,200.00",,"2,04,348.00"
04/12/26,ATW-512345XXXXXX1234-S1ANBG12-BANGALORE,0000,04/12/26,"5,000.00",,"1,99,348.00"
"""


# ── Parser ───────────────────────────────────────────────────────────────────


def test_mandate_debits_are_categorized_by_merchant_not_channel():
    assert rule_category("ACH D-ZERODHA BROKING-SIP MUTUAL FUND", "debit")[0] == "Investments"
    assert rule_category("NACH-HDFC LTD-HOME LOAN EMI", "debit")[0] == "EMI & Loans"
    assert rule_category("ACH D-ACME SERVICES 99812", "debit")[0] is None


def test_parse_values():
    assert parse_amount("1,23,456.50") == (123456.5, None)
    assert parse_amount("1,234.50 Cr") == (1234.5, "credit")
    assert parse_amount("(250.00)") == (250.0, "debit")
    assert parse_amount("-") == (None, None)
    assert parse_date("05-Dec-2026") == "2026-12-05"
    assert parse_date("5 Dec 26 10:22") == "2026-12-05"
    assert parse_date("02/12/26") == "2026-12-02"
    assert parse_date("Opening balance") is None


def test_parse_hdfc_csv_with_debit_credit_columns():
    result = parse_statement(HDFC_CSV, "hdfc.csv")
    pending = categorize(result.transactions)
    rows = [(t.date, t.direction, t.amount, t.category, t.merchant) for t in result.transactions]
    assert rows == [
        ("2026-12-01", "debit", 452.0, "Food & Dining", "Swiggy"),
        ("2026-12-02", "credit", 85000.0, "Income", "Acme Technologies"),
        ("2026-12-03", "debit", 1200.0, None, "Rahul Sharma"),
        ("2026-12-04", "debit", 5000.0, "Cash Withdrawal", "ATM withdrawal"),
    ]
    assert [t.description[:9] for t in pending] == ["UPI-RAHUL"]
    assert result.closing_balance == 199348.0


def test_parse_amount_with_type_column_and_semicolons():
    data = b"Txn Date;Description;Amount;Dr/Cr;Balance\n2026-12-05;POS AMAZON PAY INDIA;1,299.00;DR;10,000.00\n2026-12-06;IMPS from Priya;500.00;CR;10,500.00\n"
    result = parse_statement(data, "x.csv")
    assert [(t.direction, t.amount) for t in result.transactions] == [("debit", 1299.0), ("credit", 500.0)]


def test_parse_xlsx(tmp_path):
    import openpyxl

    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["Account statement"])
    sheet.append(["Transaction Date", "Particulars", "Debit", "Credit", "Balance"])
    sheet.append([date(2026, 11, 3), "BESCOM ELECTRICITY BILL", 1450, None, 20000])
    sheet.append([date(2026, 11, 4), "INTEREST CREDIT", None, 85.5, 20085.5])
    buffer = io.BytesIO()
    book.save(buffer)
    result = parse_statement(buffer.getvalue(), "statement.xlsx")
    categorize(result.transactions)
    assert [(t.date, t.direction, t.amount, t.category) for t in result.transactions] == [
        ("2026-11-03", "debit", 1450.0, "Bills & Utilities"),
        ("2026-11-04", "credit", 85.5, "Income"),
    ]


def test_parse_password_protected_xlsx():
    import openpyxl
    from msoffcrypto.format.ooxml import OOXMLFile

    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["Txn Date", "Description", "Debit", "Credit", "Balance"])
    sheet.append(["03/11/2026", "BESCOM ELECTRICITY BILL", 1450, None, 20000])
    sheet.append(["04/11/2026", "INTEREST CREDIT", None, 85.5, 20085.5])
    plain = io.BytesIO()
    book.save(plain)
    plain.seek(0)
    locked = io.BytesIO()
    OOXMLFile(plain).encrypt("SBI12345", locked)
    locked = locked.getvalue()

    with pytest.raises(StatementError) as missing:
        parse_statement(locked, "sbi.xlsx")
    assert missing.value.code == "password_required"
    with pytest.raises(StatementError) as wrong:
        parse_statement(locked, "sbi.xlsx", password="nope")
    assert wrong.value.code == "password_incorrect"
    result = parse_statement(locked, "sbi.xlsx", password="SBI12345")
    assert result.kind == "xlsx" and [(t.direction, t.amount) for t in result.transactions] == [("debit", 1450.0), ("credit", 85.5)]


def test_parse_html_disguised_as_xls():
    html = b"<html><body><table><tr><td>Date</td><td>Description</td><td>Debit</td><td>Credit</td><td>Balance</td></tr>" \
           b"<tr><td>07/12/2026</td><td>UBER INDIA TRIP</td><td>312.00</td><td></td><td>9,000.00</td></tr></table></body></html>"
    result = parse_statement(html, "statement.xls")
    categorize(result.transactions)
    assert [(t.amount, t.category, t.merchant) for t in result.transactions] == [(312.0, "Transport", "Uber")]


def test_parse_pdf_and_password_protection():
    from pypdf import PdfReader, PdfWriter

    pdf = statement_pdf()
    result = parse_statement(pdf, "s.pdf")
    categorize(result.transactions)
    assert [(t.date, t.direction, t.amount, t.category) for t in result.transactions] == [
        ("2026-12-01", "debit", 350.0, "Food & Dining"),
        ("2026-12-02", "credit", 50000.0, "Income"),
        ("2026-12-03", "debit", 649.0, "Subscriptions"),
        ("2026-12-04", "debit", 2000.0, None),
    ]

    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(pdf)))
    writer.encrypt("ASHA1990")
    buffer = io.BytesIO()
    writer.write(buffer)
    locked = buffer.getvalue()
    with pytest.raises(StatementError) as missing:
        parse_statement(locked, "s.pdf")
    assert missing.value.code == "password_required"
    with pytest.raises(StatementError) as wrong:
        parse_statement(locked, "s.pdf", password="nope")
    assert wrong.value.code == "password_incorrect"
    assert len(parse_statement(locked, "s.pdf", password="ASHA1990").transactions) == 4


def test_headerless_pdf_table_is_read_from_its_values():
    # SBI PDFs draw the column titles outside the table, so only "Balance" survives as a header cell.
    rows = [
        ["", "", "", "", "", "", "Balance"],
        ["19/09/2026", "19/09/2026", "CASH DEPOSIT SELF AT 18840\nBRANCH", "-", "-", "1,500.00", "1,500.00"],
        ["09/10/2026", "09/10/2026", "WDL TFR\nUPI/DR/323081256753/SWIGGY\nPaym", "-", "350.00", "-", "1,150.00"],
        ["12/10/2026", "12/10/2026", "DEP TFR\nUPI/CR/308453056258/RAHUL", "-", "-", "2,500.00", "3,650.00"],
        ["", "", "", "", "", "", ""],
        ["13/10/2026", "13/10/2026", "WDL TFR\nUPI/DR/151861045796/NETFLIX", "-", "649.00", "-", "3,001.00"],
    ]
    result = table_to_transactions(rows)
    assert [(t.date, t.direction, t.amount, t.balance, t.reference) for t in result.transactions] == [
        ("2026-09-19", "credit", 1500.0, 1500.0, None),
        ("2026-10-09", "debit", 350.0, 1150.0, None),
        ("2026-10-12", "credit", 2500.0, 3650.0, None),
        ("2026-10-13", "debit", 649.0, 3001.0, None),
    ]
    assert result.transactions[1].description == "WDL TFR UPI/DR/323081256753/SWIGGY Paym"

    # Credit-before-debit layouts are told apart by the running balance.
    credit_first = [[row[0], row[1], row[2], row[3], row[5], row[4], row[6]] for row in rows]
    assert [(t.direction, t.amount) for t in table_to_transactions(credit_first).transactions] == [
        ("credit", 1500.0), ("debit", 350.0), ("credit", 2500.0), ("debit", 649.0),
    ]


def test_rejects_unsupported_files():
    with pytest.raises(StatementError) as error:
        parse_statement(b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 4, "photo.png")
    assert error.value.code == "unsupported_file"


def test_rules_and_merchants():
    assert rule_category("EMIRATES AIRLINE", "debit") == (None, None)
    assert rule_category("HDFC LTD EMI 12", "debit")[0] == "EMI & Loans"
    assert rule_category("REFUND AMAZON", "credit")[0] == "Refunds"
    assert guess_merchant("UPI-RAHUL SHARMA-rahul@okaxis-dinner split") == "Rahul Sharma"


# ── API ──────────────────────────────────────────────────────────────────────


def _account(client, headers, **overrides) -> dict:
    res = client.post(f"{API}/dayflow/money/accounts", json={"name": "HDFC Savings", "bank": "HDFC", "type": "savings", "last4": "1234", **overrides}, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def _upload(client, headers, account_id, data=HDFC_CSV, name="hdfc.csv", password=None):
    form = {"account_id": account_id}
    if password is not None:
        form["password"] = password
    return client.post(f"{API}/dayflow/money/statements", data=form, files={"file": (name, data, "text/csv")}, headers=headers)


def test_money_requires_auth(client):
    assert client.get(f"{API}/dayflow/money/accounts").status_code == 401


def test_upload_imports_categorizes_and_dedupes(client, asha, monkeypatch):
    import app.dayflow.ai as ai

    fake = FakeLLM([json.dumps({"items": [
        {"i": 0, "category": "Food & Dining", "merchant": "Swiggy"},
        {"i": 2, "category": "Transfers", "merchant": "Rahul Sharma"},
    ]})])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    account = _account(client, asha["headers"])

    res = _upload(client, asha["headers"], account["id"])
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["imported"] == 4 and body["duplicates"] == 0
    assert body["period"] == {"from": "2026-12-01", "to": "2026-12-04"}
    assert len(fake.calls) == 1
    # The AI reviews every row; keyword matches arrive as hints.
    sent = json.loads(fake.calls[0]["messages"][1]["content"])["items"]
    assert [item["rule_guess"] for item in sent] == ["Food & Dining", "Income", None, "Cash Withdrawal"]
    assert "RAHUL" in sent[2]["description"]

    again = _upload(client, asha["headers"], account["id"])
    assert again.json()["imported"] == 0 and again.json()["duplicates"] == 4

    txns = client.get(f"{API}/dayflow/money/transactions", headers=asha["headers"]).json()
    assert txns["total"] == 4
    assert {row["merchant"]: row["category"] for row in txns["items"]}["Rahul Sharma"] == "Transfers"
    assert "fingerprint" not in txns["items"][0]

    accounts = client.get(f"{API}/dayflow/money/accounts", headers=asha["headers"]).json()
    assert accounts[0]["transaction_count"] == 4
    assert accounts[0]["balance"] == 199348.0
    assert accounts[0]["statement_count"] == 2


def test_upload_works_when_ai_is_down(client, asha, no_ai):
    account = _account(client, asha["headers"])
    res = _upload(client, asha["headers"], account["id"])
    assert res.status_code == 201, res.text
    categories = {row["merchant"]: row["category"] for row in client.get(f"{API}/dayflow/money/transactions", headers=asha["headers"]).json()["items"]}
    assert categories["Rahul Sharma"] == "Other"


def test_password_flow_over_http(client, asha, no_ai):
    from pypdf import PdfReader, PdfWriter

    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(statement_pdf())))
    writer.encrypt("1234")
    buffer = io.BytesIO()
    writer.write(buffer)
    account = _account(client, asha["headers"])

    first = _upload(client, asha["headers"], account["id"], buffer.getvalue(), "s.pdf")
    assert first.status_code == 422
    assert first.json()["detail"]["code"] == "password_required"
    wrong = _upload(client, asha["headers"], account["id"], buffer.getvalue(), "s.pdf", password="0000")
    assert wrong.json()["detail"]["code"] == "password_incorrect"
    ok = _upload(client, asha["headers"], account["id"], buffer.getvalue(), "s.pdf", password="1234")
    assert ok.status_code == 201 and ok.json()["imported"] == 4
    statement = client.get(f"{API}/dayflow/money/statements", headers=asha["headers"]).json()[0]
    assert "password" not in json.dumps(statement).lower()
    assert "file_sha256" not in statement


def test_accounts_are_private(client, asha, ravi, no_ai):
    account = _account(client, asha["headers"])
    _upload(client, asha["headers"], account["id"])
    assert client.get(f"{API}/dayflow/money/accounts", headers=ravi["headers"]).json() == []
    assert client.get(f"{API}/dayflow/money/transactions", headers=ravi["headers"]).json()["total"] == 0
    assert _upload(client, ravi["headers"], account["id"]).status_code == 404


def test_recategorize_learns_merchant_rule(client, asha, no_ai):
    account = _account(client, asha["headers"])
    _upload(client, asha["headers"], account["id"])
    rahul = next(row for row in client.get(f"{API}/dayflow/money/transactions", params={"q": "rahul"}, headers=asha["headers"]).json()["items"])
    res = client.patch(f"{API}/dayflow/money/transactions/{rahul['id']}", json={"category": "Food & Dining", "apply_to_merchant": True}, headers=asha["headers"])
    assert res.status_code == 200, res.text
    assert res.json()["transaction"]["category"] == "Food & Dining"

    second = _account(client, asha["headers"], name="Axis", last4="9999")
    later = HDFC_CSV.replace(b"03/12/26,UPI-RAHUL", b"09/12/26,UPI-RAHUL").replace(b",03/12/26,", b",09/12/26,")
    _upload(client, asha["headers"], second["id"], later)
    rows = client.get(f"{API}/dayflow/money/transactions", params={"account_id": second["id"], "q": "rahul"}, headers=asha["headers"]).json()["items"]
    assert rows[0]["category"] == "Food & Dining" and rows[0]["categorized_by"] == "user"
    assert client.patch(f"{API}/dayflow/money/transactions/{rahul['id']}", json={"category": "Nope"}, headers=asha["headers"]).status_code == 422


def test_category_deep_dive_and_ai_review(client, asha, monkeypatch):
    import app.dayflow.ai as ai

    data = b"""Date,Narration,Withdrawal,Deposit,Balance
03/11/2026,SWIGGY ORDER,300.00,,9000
05/12/2026,SWIGGY ORDER,400.00,,8600
06/12/2026,ZOMATO ORDER,600.00,,8000
12/12/2026,SWIGGY ORDER,"2,500.00",,5500
13/12/2026,BIGBASKET,"1,300.00",,4200
"""
    review = json.dumps({
        "verdict": "watch",
        "summary": "Swiggy is most of this.",
        "patterns": ["3 orders, mostly weekends", "", "One ₹2,500 order drove the total"],
        "actions": [
            {"title": "Skip the big weekend order", "detail": "The ₹2,500 Swiggy order.", "monthly_saving": 99999},
            {"title": "One order fewer", "detail": "Skip one.", "fewer_payments_per_month": 1, "amount_per_payment": None},
        ],
    })
    fake = FakeLLM([json.dumps({"items": []}), review])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    account = _account(client, asha["headers"])
    assert _upload(client, asha["headers"], account["id"], data).status_code == 201

    params = {"category": "Food & Dining", "from": "2026-12-01", "to": "2026-12-31"}
    detail = client.get(f"{API}/dayflow/money/category", params=params, headers=asha["headers"]).json()
    assert detail["totals"]["amount"] == 3500.0 and detail["totals"]["count"] == 3 and detail["totals"]["previous_amount"] == 300.0
    assert detail["totals"]["share"] == round(3500 * 100 / 4800, 1)
    assert [(m["merchant"], m["count"]) for m in detail["merchants"]] == [("Swiggy", 2), ("Zomato", 1)]
    assert detail["merchants"][0]["share"] == round(2900 * 100 / 3500, 1)
    assert [band["count"] for band in detail["size_bands"]] == [1, 1, 1]
    assert sum(day["count"] for day in detail["weekdays"]) == 3
    assert [month["key"] for month in detail["history"]] == ["2026-11", "2026-12"]
    assert client.get(f"{API}/dayflow/money/category", params={**params, "category": "Nope"}, headers=asha["headers"]).status_code == 422

    body = {"from": "2026-12-01", "to": "2026-12-31", "category": "Food & Dining"}
    first = client.post(f"{API}/dayflow/money/category/insights", json=body, headers=asha["headers"])
    assert first.status_code == 200, first.text
    result = first.json()
    assert result["verdict"] == "watch" and result["patterns"] == ["3 orders, mostly weekends", "One ₹2,500 order drove the total"]
    # Saving is capped at half the category's monthly (30-day) spend.
    assert result["actions"][0]["monthly_saving"] == round(round(3500 * 30 / 31) * 0.5 / 50) * 50
    # Count-based tips are priced by the server: one fewer payment at the category average.
    assert result["actions"][1]["monthly_saving"] == round(3500 / 3 / 50) * 50
    assert client.post(f"{API}/dayflow/money/category/insights", json=body, headers=asha["headers"]).json()["cached"] is True
    # The period review is cached separately from category reviews.
    assert client.post(f"{API}/dayflow/money/insights", json={"from": "2026-12-01", "to": "2026-12-31"}, headers=asha["headers"]).json()["cached"] is False


def test_recategorize_with_ai_keeps_user_choices(client, asha, monkeypatch):
    import app.dayflow.ai as ai

    fake = FakeLLM([json.dumps({"items": []})])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    account = _account(client, asha["headers"])
    _upload(client, asha["headers"], account["id"])
    rows = client.get(f"{API}/dayflow/money/transactions", headers=asha["headers"]).json()["items"]
    atm = next(row for row in rows if row["category"] == "Cash Withdrawal")
    client.patch(f"{API}/dayflow/money/transactions/{atm['id']}", json={"category": "Travel"}, headers=asha["headers"])

    fake.replies.append(json.dumps({"items": [{"i": index, "category": "Transfers", "merchant": "Rahul Sharma"} for index in range(3)]}))
    res = client.post(f"{API}/dayflow/money/recategorize", json={}, headers=asha["headers"])
    assert res.status_code == 200, res.text
    assert res.json()["reviewed"] == 3
    after = {row["id"]: row for row in client.get(f"{API}/dayflow/money/transactions", headers=asha["headers"]).json()["items"]}
    assert after[atm["id"]]["category"] == "Travel"
    assert sum(row["category"] == "Transfers" for row in after.values()) == 3


def test_summary_excludes_self_transfers_and_compares_periods(client, asha, no_ai):
    account = _account(client, asha["headers"])
    data = b"""Date,Narration,Withdrawal,Deposit,Balance
01/11/2026,SWIGGY ORDER,500.00,,1000
01/12/2026,SALARY ACME,,"50,000.00",51000
02/12/2026,SWIGGY ORDER,700.00,,50300
03/12/2026,TRANSFER TO SELF FD BOOKING,"20,000.00",,30300
05/12/2026,BIGBASKET,"1,300.00",,29000
06/12/2026,RENT DECEMBER NOBROKER,"15,000.00",,14000
"""
    assert _upload(client, asha["headers"], account["id"], data).status_code == 201
    res = client.get(f"{API}/dayflow/money/summary", params={"from": "2026-12-01", "to": "2026-12-31"}, headers=asha["headers"])
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["totals"]["income"] == 50000.0
    assert body["totals"]["expense"] == 17000.0
    assert body["totals"]["savings_rate"] == 66
    assert body["totals"]["fixed_expense"] == 15000.0 and body["totals"]["flexible_expense"] == 2000.0
    assert body["previous"]["expense"] == 500.0
    assert [row["category"] for row in body["by_category"]] == ["Rent", "Groceries", "Food & Dining"]
    assert body["trend"]["granularity"] == "day" and len(body["trend"]["points"]) == 31
    rent_day = next(point for point in body["trend"]["points"] if point["key"] == "2026-12-06")
    assert rent_day["expense"] == rent_day["fixed"] == 15000.0
    yearly = client.get(f"{API}/dayflow/money/summary", params={"from": "2026-01-01", "to": "2026-12-31"}, headers=asha["headers"]).json()
    assert yearly["trend"]["granularity"] == "month" and len(yearly["trend"]["points"]) == 12


def test_recurring_detection(client, asha, no_ai):
    account = _account(client, asha["headers"])
    today = date.today()
    rows = ["Date,Narration,Withdrawal,Deposit,Balance"]
    for months_back in (3, 2, 1, 0):
        day = today - timedelta(days=30 * months_back)
        rows.append(f"{day.strftime('%d/%m/%Y')},NETFLIX.COM,649.00,,{10000 - months_back}")
    _upload(client, asha["headers"], account["id"], "\n".join(rows).encode())
    body = client.get(f"{API}/dayflow/money/summary", params={"from": (today - timedelta(days=29)).isoformat(), "to": today.isoformat()}, headers=asha["headers"]).json()
    assert body["recurring"][0]["merchant"] == "Netflix"
    assert body["recurring"][0]["cadence"] == "monthly"


def test_insights_are_cached_until_data_changes(client, asha, monkeypatch):
    import app.dayflow.ai as ai

    reply = json.dumps({
        "headline": "You kept most of your ₹85,000 salary.",
        "category_notes": {"Food & Dining": "One Swiggy order", "Made Up": "ignored"},
        "suggestions": [
            {"category": "Food & Dining", "title": "Cap food delivery", "detail": "Set a weekly limit.", "monthly_saving": 1500},
            {"category": "Rent", "title": "Move house", "detail": "Rent is high.", "monthly_saving": 5000},
            {"category": None, "title": "Skip cash withdrawals", "detail": "Pay by UPI.", "monthly_saving": 99999},
        ],
        "watch_outs": ["Swiggy orders are adding up", "a", "b", "c"],
    })
    fake = FakeLLM([json.dumps({"items": []}), reply, reply])
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    account = _account(client, asha["headers"])
    _upload(client, asha["headers"], account["id"])
    payload = {"from": "2026-12-01", "to": "2026-12-31"}
    first = client.post(f"{API}/dayflow/money/insights", json=payload, headers=asha["headers"])
    assert first.status_code == 200, first.text
    review = first.json()
    assert review["cached"] is False
    assert len(review["categories"]) >= 2
    food = next(row for row in review["categories"] if row["category"] == "Food & Dining")
    assert food["amount"] == 452 and food["kind"] == "lifestyle" and food["note"] == "One Swiggy order"
    assert all(row["note"] is None for row in review["categories"] if row["category"] != "Food & Dining")
    # Savings are capped (half the category's monthly spend, or 30% of all spend) and rent is never a target.
    assert review["suggestions"][0] == {"title": "Cap food delivery", "detail": "Set a weekly limit.", "category": "Food & Dining", "monthly_saving": 220}
    assert [item["title"] for item in review["suggestions"]] == ["Cap food delivery", "Skip cash withdrawals"]
    assert review["suggestions"][1]["category"] is None and review["suggestions"][1]["monthly_saving"] <= round(6652 * 30 / 31 * 0.3) + 50
    # The Swiggy watch-out repeats the food tip.
    assert review["watch_outs"] == ["a", "b"] and sum(review["split"].values()) in (99, 100, 101)
    assert review["highlights"] == ["Food & Dining: One Swiggy order"]
    assert client.post(f"{API}/dayflow/money/insights", json=payload, headers=asha["headers"]).json()["cached"] is True
    assert client.post(f"{API}/dayflow/money/insights", json={**payload, "refresh": True}, headers=asha["headers"]).json()["cached"] is False
    empty = client.post(f"{API}/dayflow/money/insights", json={"from": "2020-01-01", "to": "2020-01-31"}, headers=asha["headers"])
    assert empty.status_code == 422 and empty.json()["detail"]["code"] == "no_data"


def test_delete_statement_and_account(client, asha, no_ai):
    account = _account(client, asha["headers"])
    statement_id = _upload(client, asha["headers"], account["id"]).json()["statement"]["id"]
    assert client.delete(f"{API}/dayflow/money/statements/{statement_id}", headers=asha["headers"]).status_code == 204
    assert client.get(f"{API}/dayflow/money/transactions", headers=asha["headers"]).json()["total"] == 0
    _upload(client, asha["headers"], account["id"])
    assert client.delete(f"{API}/dayflow/money/accounts/{account['id']}", headers=asha["headers"]).status_code == 204
    assert client.get(f"{API}/dayflow/money/accounts", headers=asha["headers"]).json() == []
    assert client.get(f"{API}/dayflow/money/transactions", headers=asha["headers"]).json()["total"] == 0


def test_wipe_removes_money_and_chat(client, asha, db, no_ai):
    account = _account(client, asha["headers"])
    _upload(client, asha["headers"], account["id"])
    db["dayflow_assistant_messages"].insert_one({"id": "m1", "user_id": asha["user"]["id"], "conversation_id": "c1", "role": "user", "content": "hi", "created_at": "x"})
    assert client.delete(f"{API}/dayflow/data", headers=asha["headers"]).status_code == 204
    assert db["dayflow_money_transactions"].count_documents({"user_id": asha["user"]["id"]}) == 0
    assert db["dayflow_assistant_messages"].count_documents({"user_id": asha["user"]["id"]}) == 0


# ── Assistant ────────────────────────────────────────────────────────────────


def _seed_planner(client, headers, today: date):
    tasks = [
        {"id": "t1", "title": "Morning run", "scheduled_date": (today - timedelta(days=1)).isoformat(), "start_time": "07:00", "status": "completed", "updated_at": "2026-12-20T10:00:00.000Z"},
        {"id": "t2", "title": "Write report", "scheduled_date": (today - timedelta(days=2)).isoformat(), "start_time": "10:00", "status": "missed", "updated_at": "2026-12-20T10:00:00.000Z"},
        {"id": "t3", "title": "Team sync", "scheduled_date": (today + timedelta(days=1)).isoformat(), "start_time": "09:00", "end_time": "10:00", "status": "pending", "updated_at": "2026-12-20T10:00:00.000Z"},
    ]
    res = client.post(f"{API}/dayflow/sync", json={"tasks": tasks, "goals": [{"id": "g1", "title": "Get fit", "updated_at": "2026-12-20T10:00:00.000Z"}]}, headers=headers)
    assert res.status_code == 200, res.text


def test_assistant_queries_data_then_answers(client, asha, monkeypatch):
    import app.dayflow.ai as ai

    today = date.today()
    _seed_planner(client, asha["headers"], today)
    replies = [
        json.dumps({"type": "query", "queries": [{"tool": "tasks", "from": (today - timedelta(days=7)).isoformat(), "to": today.isoformat()}]}),
        json.dumps({"type": "answer", "message": "You finished **1 of 2** tasks last week.", "suggestions": ["Plan tomorrow", "How is my goal going?"]}),
    ]
    fake = FakeLLM(replies)
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    res = client.post(f"{API}/dayflow/assistant/chat", json={"message": "How did my week go?", "today": today.isoformat()}, headers=asha["headers"])
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["messages"][1]["content"] == "You finished **1 of 2** tasks last week."
    assert body["messages"][1]["suggestions"] == ["Plan tomorrow", "How is my goal going?"]
    system = fake.calls[0]["messages"][0]["content"]
    assert "Team sync" in system and "Get fit" in system and "No bank accounts" in system
    assert '"current_streak_days": 1' in system
    query_result = fake.calls[1]["messages"][-1]["content"]
    assert "Write report" in query_result and "missed" in query_result

    history = client.get(f"{API}/dayflow/assistant/conversation", headers=asha["headers"]).json()
    assert history["conversation_id"] == body["conversation_id"]
    assert [m["role"] for m in history["messages"]] == ["user", "assistant"]


def test_assistant_proposes_validated_actions(client, asha, monkeypatch):
    import app.dayflow.ai as ai

    today = date.today()
    _seed_planner(client, asha["headers"], today)
    tomorrow = (today + timedelta(days=1)).isoformat()
    answer = {
        "type": "answer",
        "message": "Here's a reading habit and a quick task.",
        "actions": [
            {"type": "create_goal", "goal": {"title": "Read 4 books"}, "tasks": [
                {"title": "Read 20 pages", "date": tomorrow, "start_time": "21:00", "end_time": "21:30", "repeat_type": "daily"},
                {"title": "Second schedule is dropped", "date": tomorrow, "start_time": "07:00"},
            ]},
            {"type": "create_task", "task": {"title": "Clashes with sync", "date": tomorrow, "start_time": "09:30"}},
            {"type": "create_task", "task": {"title": "Pay rent", "date": tomorrow, "start_time": "18:00", "priority": "high"}},
        ],
    }
    monkeypatch.setattr(ai, "_llm_client", lambda: FakeLLM([json.dumps(answer)]))
    body = client.post(f"{API}/dayflow/assistant/chat", json={"message": "Help me read more and remind me to pay rent", "today": today.isoformat()}, headers=asha["headers"]).json()
    reply = body["messages"][1]
    assert [action["type"] for action in reply["actions"]] == ["create_goal", "create_goal"]
    assert reply["actions"][0]["goal"]["title"] == "Read 4 books"
    assert [task["title"] for task in reply["actions"][0]["tasks"]] == ["Read 20 pages"]
    assert reply["actions"][1]["goal"]["title"] == "Pay rent" and reply["actions"][1]["goal"]["target_date"] == tomorrow
    assert reply["actions"][1]["tasks"][0]["title"] == "Pay rent"
    assert all(action["status"] == "proposed" for action in reply["actions"])

    res = client.post(f"{API}/dayflow/assistant/actions", json={"message_id": reply["id"], "action_id": reply["actions"][1]["id"], "status": "applied"}, headers=asha["headers"])
    assert res.status_code == 200
    stored = client.get(f"{API}/dayflow/assistant/conversation", headers=asha["headers"]).json()["messages"][1]
    assert [action["status"] for action in stored["actions"]] == ["proposed", "applied"]


def test_assistant_sees_money_and_runs_spending_query(client, asha, monkeypatch):
    import app.dayflow.ai as ai

    replies = [
        json.dumps({"items": []}),
        json.dumps({"type": "query", "queries": [{"tool": "transactions", "from": "2026-12-01", "to": "2026-12-31", "q": "swiggy"}, {"tool": "spending", "from": "2026-12-01", "to": "2026-12-31"}]}),
        json.dumps({"type": "answer", "message": "You spent **₹452** on Swiggy in December."}),
    ]
    fake = FakeLLM(replies)
    monkeypatch.setattr(ai, "_llm_client", lambda: fake)
    account = _account(client, asha["headers"])
    _upload(client, asha["headers"], account["id"])
    res = client.post(f"{API}/dayflow/assistant/chat", json={"message": "How much did I spend on Swiggy in December?", "today": "2026-12-20"}, headers=asha["headers"])
    assert res.status_code == 200, res.text
    assert "HDFC Savings" in fake.calls[1]["messages"][0]["content"]
    results = fake.calls[2]["messages"][-1]["content"]
    assert '"total_debit": 452.0' in results and "Food & Dining" in results


def test_assistant_unavailable(client, asha, no_ai):
    res = client.post(f"{API}/dayflow/assistant/chat", json={"message": "hi"}, headers=asha["headers"])
    assert res.status_code == 503


def test_assistant_conversations_are_private(client, asha, ravi, monkeypatch):
    import app.dayflow.ai as ai

    monkeypatch.setattr(ai, "_llm_client", lambda: FakeLLM([json.dumps({"type": "answer", "message": "Hello Asha"})]))
    conversation = client.post(f"{API}/dayflow/assistant/chat", json={"message": "hi"}, headers=asha["headers"]).json()["conversation_id"]
    assert client.get(f"{API}/dayflow/assistant/conversation", params={"conversation_id": conversation}, headers=ravi["headers"]).json()["messages"] == []
