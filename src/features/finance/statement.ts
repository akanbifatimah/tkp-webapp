import type { ChurchDetails } from "@/features/mgt/mgt-types";
import { FUND_LABEL, METHOD_LABEL, moneyExact, periodLabel, type ContributionStatement } from "./finance-types";

/**
 * Contribution statements (Finance, TKP review, Dec 2026): one per person, for
 * any period. US wording for cash gifts to a church: the amounts and dates,
 * and that no goods or services were given in return other than intangible
 * religious benefits. `statementHtml` has no browser dependencies, so the
 * mobile app prints the same document.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const long = (iso: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
const IRS = (church: ChurchDetails) =>
  `No goods or services were provided in exchange for these contributions, other than intangible religious benefits. ${church.name} is a church, a tax-exempt organization under section 501(c)(3) of the Internal Revenue Code. Please keep this statement with your tax records.`;

export function statementHtml(church: ChurchDetails, items: ContributionStatement[], logoUrl: string) {
  const issued = long(new Date().toISOString());
  const page = (s: ContributionStatement) => `<section class="page">
    <header>
      <img src="${esc(logoUrl)}" alt="">
      <div class="church"><b>${esc(church.name)}</b><br>${esc(church.address)}<br>EIN ${esc(church.ein)} · ${esc(church.email)}</div>
    </header>
    <h1>Contribution statement</h1>
    <div class="meta"><b>${esc(s.name)}</b>${s.memberNo ? ` · Member ${esc(s.memberNo)}` : ""}${s.email ? ` · ${esc(s.email)}` : ""}<br>${esc(periodLabel(s.period))} · Issued ${esc(issued)}</div>
    <table>
      <thead><tr><th>Date</th><th>Ref</th><th>Fund</th><th>How given</th><th class="r">Amount</th></tr></thead>
      <tbody>${s.lines.length ? s.lines.map((l) => `<tr><td>${esc(long(l.date))}</td><td>${esc(l.ref)}</td><td>${esc(FUND_LABEL[l.fund])}</td><td>${esc(METHOD_LABEL[l.method])}</td><td class="r">${esc(moneyExact(l.amount))}</td></tr>`).join("") : `<tr><td colspan="5">No contributions in this period.</td></tr>`}</tbody>
    </table>
    <table class="sum">
      <tbody>${s.byFund.map((f) => `<tr><td>${esc(FUND_LABEL[f.fund])}</td><td class="r">${f.count} ${f.count === 1 ? "gift" : "gifts"}</td><td class="r">${esc(moneyExact(f.total))}</td></tr>`).join("")}
      <tr class="total"><td>Total</td><td class="r">${s.lines.length} ${s.lines.length === 1 ? "gift" : "gifts"}</td><td class="r">${esc(moneyExact(s.total))}</td></tr></tbody>
    </table>
    <div class="note"><p>${esc(IRS(church))}</p></div>
    <div class="sign">With gratitude,<br><br><b>${esc(church.signer)}</b><br>${esc(church.name)}</div>
  </section>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Contribution statement${items.length === 1 ? ` · ${esc(items[0]!.name)}` : "s"}</title><style>
    @page { size: Letter; margin: 16mm; }
    body { font: 12px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #210e0a; margin: 0; }
    .page { break-after: page; padding: 4px; }
    .page:last-child { break-after: auto; }
    header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #6e0d12; padding-bottom: 10px; margin-bottom: 18px; gap: 12px; }
    header img { height: 44px; }
    .church { text-align: right; font-size: 11px; color: #6b5f57; }
    .church b { color: #210e0a; font-size: 13px; }
    h1 { font: 600 20px Georgia, serif; margin: 0 0 4px; }
    .meta { color: #6b5f57; margin-bottom: 14px; }
    .meta b { color: #210e0a; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 14px; }
    th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #6b5f57; border-bottom: 1.5px solid #210e0a; padding: 5px 6px; }
    td { border-bottom: 1px solid #e5dccd; padding: 5px 6px; }
    .r { text-align: right; font-variant-numeric: tabular-nums; }
    .sum { width: 60%; margin-left: auto; }
    .sum .total td { font-weight: 700; border-top: 1.5px solid #210e0a; border-bottom: 0; }
    .note { background: #faf6ef; border: 1px solid #e5dccd; border-radius: 8px; padding: 10px 12px; font-size: 11px; }
    .note p { margin: 0; }
    .sign { margin-top: 24px; }
  </style></head><body>${items.map(page).join("")}</body></html>`;
}

/** Opens the print dialog with the statements (one or more pages per person). */
export function printStatements(church: ChurchDetails, items: ContributionStatement[]) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(statementHtml(church, items, `${location.origin}/tkp-logo.png`));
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
    window.setTimeout(go, 1500);
  } else go();
}

async function logoData(): Promise<string | null> {
  try {
    const blob = await (await fetch("/tkp-logo.png")).blob();
    return await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => res(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Downloads the statements as one PDF (each person starts a new page). jsPDF loads only when needed. */
export async function downloadStatementsPdf(church: ChurchDetails, items: ContributionStatement[], fileName: string) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  const ink: [number, number, number] = [33, 14, 10];
  const muted: [number, number, number] = [107, 95, 87];
  const maroon: [number, number, number] = [110, 13, 18];
  const line: [number, number, number] = [229, 220, 205];
  const logo = await logoData();
  const cols = [
    { h: "Date", x: M, w: 90 },
    { h: "Ref", x: M + 90, w: 80 },
    { h: "Fund", x: M + 170, w: 120 },
    { h: "How given", x: M + 290, w: 110 },
    { h: "Amount", x: W - M, w: 0, right: true },
  ];
  items.forEach((s, i) => {
    if (i) doc.addPage();
    let y = M;
    const header = () => {
      if (logo) doc.addImage(logo, "PNG", M, y - 4, 40, 40);
      doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(...ink).text(church.name, W - M, y + 6, { align: "right" });
      doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...muted);
      doc.text(church.address, W - M, y + 19, { align: "right" });
      doc.text(`EIN ${church.ein} · ${church.email}`, W - M, y + 30, { align: "right" });
      y += 46;
      doc.setDrawColor(...maroon).setLineWidth(1.5).line(M, y, W - M, y);
      y += 26;
    };
    const tableHead = () => {
      doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(...muted);
      for (const c of cols) doc.text(c.h.toUpperCase(), c.x, y, c.right ? { align: "right" } : undefined);
      y += 6;
      doc.setDrawColor(...ink).setLineWidth(1).line(M, y, W - M, y);
      y += 14;
      doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(...ink);
    };
    header();
    doc.setFont("times", "bold").setFontSize(20).setTextColor(...ink).text("Contribution statement", M, y);
    y += 18;
    doc.setFont("helvetica", "bold").setFontSize(10).text(s.name, M, y);
    doc.setFont("helvetica", "normal").setTextColor(...muted).text([s.memberNo ? `Member ${s.memberNo}` : "", s.email].filter(Boolean).join(" · "), M + doc.getTextWidth(s.name) + 8, y);
    y += 14;
    doc.text(`${periodLabel(s.period)} · Issued ${long(new Date().toISOString())}`, M, y);
    y += 26;
    tableHead();
    if (!s.lines.length) {
      doc.text("No contributions in this period.", M, y);
      y += 18;
    }
    for (const l of s.lines) {
      if (y > H - M - 40) {
        doc.addPage();
        y = M;
        doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...muted).text(`${s.name} · ${periodLabel(s.period)} (continued)`, M, y);
        y += 24;
        tableHead();
      }
      const cells = [long(l.date), l.ref, FUND_LABEL[l.fund], METHOD_LABEL[l.method], moneyExact(l.amount)];
      cols.forEach((c, k) => doc.text(cells[k]!, c.x, y, c.right ? { align: "right" } : undefined));
      y += 6;
      doc.setDrawColor(...line).setLineWidth(0.5).line(M, y, W - M, y);
      y += 13;
    }
    // Totals by fund
    const need = 30 + (s.byFund.length + 1) * 16 + 110;
    if (y + need > H - M) {
      doc.addPage();
      y = M + 10;
    }
    y += 8;
    const left = W / 2;
    doc.setFontSize(9.5).setTextColor(...ink);
    for (const f of s.byFund) {
      doc.text(FUND_LABEL[f.fund], left, y);
      doc.setTextColor(...muted).text(`${f.count} ${f.count === 1 ? "gift" : "gifts"}`, W - M - 110, y, { align: "right" });
      doc.setTextColor(...ink).text(moneyExact(f.total), W - M, y, { align: "right" });
      y += 16;
    }
    doc.setDrawColor(...ink).setLineWidth(1).line(left, y - 10, W - M, y - 10);
    y += 2;
    doc.setFont("helvetica", "bold").text("Total", left, y);
    doc.text(`${s.lines.length} ${s.lines.length === 1 ? "gift" : "gifts"}`, W - M - 110, y, { align: "right" });
    doc.text(moneyExact(s.total), W - M, y, { align: "right" });
    y += 26;
    // The IRS note
    doc.setFont("helvetica", "normal").setFontSize(8.5);
    const note = doc.splitTextToSize(IRS(church), W - 2 * M - 20);
    const boxH = note.length * 11 + 16;
    doc.setFillColor(250, 246, 239).setDrawColor(...line).roundedRect(M, y, W - 2 * M, boxH, 6, 6, "FD");
    doc.setTextColor(...ink).text(note, M + 10, y + 14);
    y += boxH + 28;
    doc.setFontSize(10).text("With gratitude,", M, y);
    doc.setFont("helvetica", "bold").text(church.signer, M, y + 28);
    doc.setFont("helvetica", "normal").setTextColor(...muted).text(church.name, M, y + 41);
  });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...muted).text(`Page ${p} of ${pages}`, W - M, H - 24, { align: "right" });
  }
  doc.save(fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`);
}
