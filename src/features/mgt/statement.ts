import { CONDITION_LABEL, DESTINATION_LABEL, type ChurchDetails, type Offer, type StatementGift } from "./mgt-types";

/**
 * Giving statement and tax receipt for gifts in kind (PRD §8.6). Opened in a
 * print frame: "Save as PDF" makes the PDF; production emails the same PDF
 * through Brevo. US rules for non-cash gifts: describe each item, state that
 * nothing was given in return, and never put a value on it (the donor does).
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const long = (iso: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

/** `church` comes from Admin › Settings (useChurch). */
export type StatementDoc = { church: ChurchDetails; donor: string; email: string; year: number | null; gifts: StatementGift[]; single?: boolean };

export const giftFromOffer = (o: Offer): StatementGift => ({ ref: o.ref, date: (o.receivedAt ?? o.createdAt).slice(0, 10), item: o.item, quantity: o.quantity, unit: o.unit, condition: o.condition, destination: o.destination });

export function statementHtml(d: StatementDoc) {
  const CHURCH = d.church;
  const title = d.single ? "Receipt for a gift in kind" : `${d.year} giving statement and tax receipt`;
  const issued = long(new Date().toISOString());
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} · ${esc(d.donor)}</title><style>
    @page { size: Letter; margin: 18mm; }
    body { font: 12px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #210e0a; }
    header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #7a1f1f; padding-bottom: 10px; margin-bottom: 18px; }
    header img { height: 44px; }
    .church { text-align: right; font-size: 11px; color: #6b5f57; }
    .church b { color: #210e0a; font-size: 13px; }
    h1 { font: 600 20px Georgia, serif; margin: 0 0 4px; }
    .meta { color: #6b5f57; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0 18px; }
    th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #6b5f57; border-bottom: 1.5px solid #210e0a; padding: 6px; }
    td { border-bottom: 1px solid #e5dccd; padding: 6px; vertical-align: top; }
    .note { background: #faf6ef; border: 1px solid #e5dccd; border-radius: 8px; padding: 10px 12px; font-size: 11px; }
    .note p { margin: 0 0 6px; }
    .sign { margin-top: 26px; }
  </style></head><body>
    <header>
      <img src="${location.origin}/tkp-logo.png" alt="">
      <div class="church"><b>${esc(CHURCH.name)}</b><br>${esc(CHURCH.address)}<br>EIN ${esc(CHURCH.ein)} · ${esc(CHURCH.email)}</div>
    </header>
    <h1>${esc(title)}</h1>
    <div class="meta">For <b>${esc(d.donor)}</b>${d.email ? ` (${esc(d.email)})` : ""} · Issued ${esc(issued)}</div>
    <p>Thank you for your generosity. ${d.single ? "This confirms the gift below, received by" : `This confirms the gifts in kind you gave in ${d.year}, received by`} ${esc(CHURCH.name)}.</p>
    <table>
      <thead><tr><th>Date received</th><th>Ref</th><th>Description</th><th>Quantity</th><th>Condition</th><th>Used by</th></tr></thead>
      <tbody>${d.gifts
        .map((g) => `<tr><td>${esc(long(g.date))}</td><td>${esc(g.ref)}</td><td>${esc(g.item)}</td><td>${g.quantity} ${esc(g.unit)}</td><td>${esc(CONDITION_LABEL[g.condition])}</td><td>${esc(DESTINATION_LABEL[g.destination])}</td></tr>`)
        .join("")}</tbody>
    </table>
    <div class="note">
      <p><b>No goods or services were provided in exchange for ${d.gifts.length === 1 ? "this contribution" : "these contributions"}.</b></p>
      <p>${esc(CHURCH.name)} is a church, a tax-exempt organization under section 501(c)(3) of the Internal Revenue Code. Gifts to it may be tax-deductible to the extent the law allows.</p>
      <p>The church does not place a value on gifts in kind. You decide their fair market value. For non-cash gifts worth more than $500 in a year, the IRS asks for Form 8283; items worth more than $5,000 usually need a qualified appraisal.</p>
      <p>Please keep this receipt with your tax records.</p>
    </div>
    <div class="sign">With gratitude,<br><br><b>${esc(CHURCH.signer)}</b><br>${esc(CHURCH.name)}</div>
  </body></html>`;
}

/** Opens the print dialog with the statement; "Save as PDF" makes the file. */
export function printStatement(d: StatementDoc) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(statementHtml(d));
  doc.close();
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 1000);
  };
  const img = doc.querySelector("img");
  if (img && !img.complete) {
    img.onload = go;
    img.onerror = go;
    window.setTimeout(go, 1000);
  } else go();
}

