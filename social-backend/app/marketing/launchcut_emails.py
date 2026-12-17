"""LaunchCut transactional emails: customer order confirmation and internal new-order alert.

Pure builders: every function returns ``{"subject", "html", "text"}`` and performs no I/O, so they are
easy to test. HTML is table-based with inline styles for email-client compatibility; every dynamic
value is escaped.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from html import escape
from typing import Sequence
from urllib.parse import quote

IST = timezone(timedelta(hours=5, minutes=30), "IST")

INK = "#14182f"
MUTED = "#5b6178"
LINE = "#e6e8f0"
PAPER = "#f4f5f9"
CTA = "#f0a03c"
FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"


@dataclass
class EmailAttachment:
    filename: str
    size_label: str
    url: str | None = None  # signed link; only ever set for the internal email


@dataclass
class OrderEmailData:
    name: str
    email: str
    product_url: str
    notes: str
    amount_label: str
    currency: str
    order_ref: str
    payment_id: str
    razorpay_payment_id: str
    razorpay_order_id: str
    paid_at: datetime  # timezone-aware
    contact_id: str
    attachments: Sequence[EmailAttachment] = field(default_factory=list)
    site_url: str = "https://launch-cut.com"
    support_email: str = ""
    admin_url: str = ""
    attachment_links_note: str = ""


def order_ref(payment_id: str) -> str:
    """Short, human-friendly order reference shown to the customer and in the admin."""
    return "LC-" + str(payment_id).replace("-", "")[:8].upper()


def parse_recipients(raw: str | None) -> list[str]:
    """Split a comma / semicolon / whitespace separated list into unique, plausible addresses."""
    seen: dict[str, str] = {}
    for part in re.split(r"[,\s;]+", raw or ""):
        candidate = part.strip().strip("<>")
        if candidate and "@" in candidate and "." in candidate.split("@", 1)[1]:
            seen.setdefault(candidate.lower(), candidate)
    return list(seen.values())


def delivery_deadline(paid_at: datetime) -> datetime:
    """48 hours after the clock starts; orders paid on Sat/Sun start Monday 00:00 IST."""
    start = paid_at.astimezone(IST)
    if start.weekday() >= 5:
        monday = (start + timedelta(days=7 - start.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        start = monday
    return start + timedelta(hours=48)


def _fmt_date(value: datetime) -> str:
    return value.astimezone(IST).strftime("%-d %b %Y")


def _fmt_datetime(value: datetime) -> str:
    return value.astimezone(IST).strftime("%a, %-d %b %Y, %-I:%M %p IST")


def _safe_header(value: str, limit: int = 60) -> str:
    return re.sub(r"[\r\n\t]+", " ", value).strip()[:limit]


def _link(url: str, label: str | None = None) -> str:
    safe = escape(url, quote=True)
    if not re.match(r"^https?://", url, re.I):
        return escape(label or url)
    return f'<a href="{safe}" style="color:{INK};text-decoration:underline;word-break:break-all">{escape(label or url)}</a>'


def _button(url: str, label: str) -> str:
    return (
        f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
        f'<td bgcolor="{CTA}" style="border-radius:8px">'
        f'<a href="{escape(url, quote=True)}" style="display:inline-block;padding:13px 22px;font-family:{FONT};'
        f'font-size:15px;font-weight:700;color:{INK};text-decoration:none;border-radius:8px">{escape(label)}</a>'
        f"</td></tr></table>"
    )


def _rows(items: Sequence[tuple[str, str]]) -> str:
    """Label/value table; values are already-escaped HTML."""
    out = []
    for i, (label, value_html) in enumerate(items):
        border = f"border-top:1px solid {LINE};" if i else ""
        out.append(
            f'<tr><td style="{border}padding:10px 0;font-size:13px;color:{MUTED};width:132px;vertical-align:top">'
            f'{escape(label)}</td><td style="{border}padding:10px 0;font-size:14px;color:{INK};'
            f'vertical-align:top;word-break:break-word">{value_html}</td></tr>'
        )
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        + "".join(out)
        + "</table>"
    )


def _card(inner: str) -> str:
    return (
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        f'style="border:1px solid {LINE};border-radius:10px;margin:0 0 24px"><tr>'
        f'<td style="padding:6px 18px">{inner}</td></tr></table>'
    )


def _h2(text: str) -> str:
    return f'<h2 style="margin:28px 0 10px;font-size:15px;font-weight:700;color:{INK}">{escape(text)}</h2>'


def _layout(*, preheader: str, title: str, body: str, footer: str) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<title>{escape(title)}</title>
</head>
<body style="margin:0;padding:0;background:{PAPER};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">{escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{PAPER}">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
    <tr><td style="padding:0 4px 16px;font-family:{FONT};font-size:20px;font-weight:800;color:{INK};letter-spacing:-0.02em">
      <span style="display:inline-block;width:10px;height:10px;background:{CTA};border-radius:2px;margin-right:8px"></span>LaunchCut
    </td></tr>
    <tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid {LINE};border-radius:14px;padding:32px 32px 28px;font-family:{FONT};color:{INK};font-size:15px;line-height:1.6">
      {body}
    </td></tr>
    <tr><td style="padding:18px 8px 0;font-family:{FONT};font-size:12px;line-height:1.6;color:{MUTED};text-align:center">
      {footer}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>"""


def _notes_block(notes: str) -> str:
    return (
        f'<div style="margin:0 0 4px;padding:14px 16px;background:{PAPER};border-radius:8px;font-size:14px;'
        f'line-height:1.6;white-space:pre-wrap;word-break:break-word">{escape(notes)}</div>'
    )


# ───────────────────────────── customer ─────────────────────────────


def build_customer_email(d: OrderEmailData) -> dict[str, str]:
    first = escape((d.name.split() or ["there"])[0] if d.name else "there")
    deadline = _fmt_datetime(delivery_deadline(d.paid_at))
    weekend = d.paid_at.astimezone(IST).weekday() >= 5
    clock_note = (
        "Your order arrived over the weekend, so the 48-hour clock starts Monday."
        if weekend
        else "The 48-hour clock started when your payment went through."
    )

    receipt = _card(
        _rows(
            [
                ("Order", f"<strong>{escape(d.order_ref)}</strong>"),
                ("Amount paid", f"<strong>{escape(d.amount_label)}</strong>"),
                ("Date", escape(_fmt_date(d.paid_at))),
                ("Payment ID", escape(d.razorpay_payment_id or "—")),
                ("Product", _link(d.product_url)),
                ("First cut by", f"<strong>{escape(deadline)}</strong>"),
            ]
        )
    )

    steps = [
        ("Now", "We read your link and your notes and plan the script."),
        ("Within 48 hours", "We record the voiceover, cut the video from your real product and send you a private link."),
        ("After that", "Ask for one round of changes, then download the final file and post copy for X, LinkedIn and Product Hunt."),
    ]
    steps_html = "".join(
        f'<tr><td style="padding:6px 14px 6px 0;font-size:13px;font-weight:700;color:{INK};white-space:nowrap;'
        f'vertical-align:top">{escape(when)}</td><td style="padding:6px 0;font-size:14px;color:{MUTED};'
        f'vertical-align:top">{escape(what)}</td></tr>'
        for when, what in steps
    )

    extra = ""
    if d.notes:
        extra += _h2("Your notes") + _notes_block(d.notes)
    if d.attachments:
        items = "".join(
            f'<li style="margin:0 0 4px">{escape(a.filename)} <span style="color:{MUTED}">({escape(a.size_label)})</span></li>'
            for a in d.attachments
        )
        extra += _h2(f"Files we received ({len(d.attachments)})") + (
            f'<ul style="margin:0;padding-left:20px;font-size:14px">{items}</ul>'
        )

    reply = f"mailto:{d.support_email}?subject={quote(f'Order {d.order_ref}')}" if d.support_email else ""
    help_block = (
        f'<p style="margin:0 0 14px;font-size:14px;color:{MUTED}">Does your product sit behind a sign-in? '
        f"Reply to this email with a demo login or a few screenshots and we will use them in the video.</p>"
        + (_button(reply, "Reply to this email") if reply else "")
    )

    body = f"""
      <h1 style="margin:0 0 6px;font-size:24px;line-height:1.25;letter-spacing:-0.02em">Your order is confirmed</h1>
      <p style="margin:0 0 22px;color:{MUTED}">Hi {first}, thanks for ordering a 30-second launch video. We have your payment and your details. {escape(clock_note)}</p>
      {receipt}
      <h2 style="margin:0 0 6px;font-size:15px;font-weight:700">What happens next</h2>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 4px">{steps_html}</table>
      {extra}
      <div style="margin-top:28px;padding-top:22px;border-top:1px solid {LINE}">{help_block}</div>
    """
    site = d.site_url.rstrip("/")
    footer = (
        f"LaunchCut · 30-second launch videos<br>"
        f'<a href="{escape(site, quote=True)}/legal/refund.html" style="color:{MUTED}">Refund policy</a> · '
        f'<a href="{escape(site, quote=True)}/legal/terms.html" style="color:{MUTED}">Terms</a> · '
        f'<a href="{escape(site, quote=True)}/legal/privacy.html" style="color:{MUTED}">Privacy</a><br>'
        f"You are receiving this because you placed order {escape(d.order_ref)}."
    )

    text_lines = [
        "Your LaunchCut order is confirmed",
        "",
        f"Hi {(d.name.split() or ['there'])[0] if d.name else 'there'}, thanks for ordering a 30-second launch video. {clock_note}",
        "",
        f"Order:        {d.order_ref}",
        f"Amount paid:  {d.amount_label}",
        f"Date:         {_fmt_date(d.paid_at)}",
        f"Payment ID:   {d.razorpay_payment_id or '-'}",
        f"Product:      {d.product_url}",
        f"First cut by: {deadline}",
        "",
        "What happens next",
        *[f"- {when}: {what}" for when, what in steps],
    ]
    if d.notes:
        text_lines += ["", "Your notes:", d.notes]
    if d.attachments:
        text_lines += ["", f"Files we received ({len(d.attachments)}):", *[f"- {a.filename} ({a.size_label})" for a in d.attachments]]
    text_lines += [
        "",
        "Does your product sit behind a sign-in? Reply to this email with a demo login or a few screenshots.",
        "",
        f"LaunchCut · {site}",
    ]
    return {
        "subject": f"Order confirmed: your LaunchCut video ({d.order_ref})",
        "html": _layout(
            preheader=f"We have your payment of {d.amount_label}. Your first cut arrives by {deadline}.",
            title="Your LaunchCut order is confirmed",
            body=body,
            footer=footer,
        ),
        "text": "\n".join(text_lines),
    }


# ───────────────────────────── internal ─────────────────────────────


def build_admin_email(d: OrderEmailData) -> dict[str, str]:
    deadline = _fmt_datetime(delivery_deadline(d.paid_at))
    who = d.name or d.email

    details = _card(
        _rows(
            [
                ("Name", escape(d.name or "—")),
                ("Email", f'<a href="mailto:{escape(d.email, quote=True)}" style="color:{INK}">{escape(d.email)}</a>'),
                ("Product URL", _link(d.product_url)),
                ("Amount", f"<strong>{escape(d.amount_label)}</strong> ({escape(d.currency)})"),
                ("Paid", escape(_fmt_datetime(d.paid_at))),
                ("Deliver by", f"<strong>{escape(deadline)}</strong>"),
                ("Order", escape(d.order_ref)),
                ("Razorpay payment", escape(d.razorpay_payment_id or "—")),
                ("Razorpay order", escape(d.razorpay_order_id or "—")),
            ]
        )
    )

    extra = ""
    if d.notes:
        extra += _h2("Customer notes") + _notes_block(d.notes)
    else:
        extra += _h2("Customer notes") + f'<p style="margin:0;color:{MUTED};font-size:14px">No notes provided.</p>'
    if d.attachments:
        items = []
        for a in d.attachments:
            name = _link(a.url, a.filename) if a.url else escape(a.filename)
            items.append(f'<li style="margin:0 0 6px">{name} <span style="color:{MUTED}">({escape(a.size_label)})</span></li>')
        extra += _h2(f"Attachments ({len(d.attachments)})") + f'<ul style="margin:0 0 6px;padding-left:20px;font-size:14px">{"".join(items)}</ul>'
        if d.attachment_links_note:
            extra += f'<p style="margin:6px 0 0;font-size:12px;color:{MUTED}">{escape(d.attachment_links_note)}</p>'
    else:
        extra += _h2("Attachments") + f'<p style="margin:0;color:{MUTED};font-size:14px">None uploaded.</p>'

    cta = f'<div style="margin-top:26px">{_button(d.admin_url, "Open in admin")}</div>' if d.admin_url else ""
    body = f"""
      <p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:{MUTED}">New paid order</p>
      <h1 style="margin:0 0 18px;font-size:24px;line-height:1.25;letter-spacing:-0.02em">{escape(d.amount_label)} from {escape(who)}</h1>
      {details}
      {extra}
      {cta}
      <p style="margin:22px 0 0;font-size:12px;color:{MUTED}">Reply to this email to write to the customer directly.</p>
    """
    footer = "LaunchCut internal notification · sent to the order notification list"

    text_lines = [
        f"New paid LaunchCut order: {d.amount_label} from {who}",
        "",
        f"Name:             {d.name or '-'}",
        f"Email:            {d.email}",
        f"Product URL:      {d.product_url}",
        f"Amount:           {d.amount_label} ({d.currency})",
        f"Paid:             {_fmt_datetime(d.paid_at)}",
        f"Deliver by:       {deadline}",
        f"Order:            {d.order_ref}",
        f"Razorpay payment: {d.razorpay_payment_id or '-'}",
        f"Razorpay order:   {d.razorpay_order_id or '-'}",
        "",
        "Customer notes:",
        d.notes or "(none)",
        "",
        f"Attachments ({len(d.attachments)}):" if d.attachments else "Attachments: none",
        *[f"- {a.filename} ({a.size_label}){': ' + a.url if a.url else ''}" for a in d.attachments],
    ]
    if d.admin_url:
        text_lines += ["", f"Open in admin: {d.admin_url}"]
    return {
        "subject": f"New LaunchCut order: {d.amount_label} · {_safe_header(who)}",
        "html": _layout(
            preheader=f"{who} paid {d.amount_label}. Deliver by {deadline}.",
            title="New LaunchCut order",
            body=body,
            footer=footer,
        ),
        "text": "\n".join(text_lines),
    }
