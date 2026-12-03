/**
 * A plain table PDF (run sheet, band sheet and so on, PRD EV-31): landscape
 * A4, a title and subtitle, the header row repeated on every page, wrapped
 * cells and page numbers. jsPDF is loaded only when someone downloads.
 */
export type PdfTable = { title: string; columns: string[]; rows: string[][] };

export async function downloadTablePdf(fileName: string, title: string, subtitle: string, tables: PdfTable[]) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 32;
  const maroon: [number, number, number] = [110, 13, 18];
  let y = M;

  const heading = () => {
    doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(...maroon).text(title, M, y + 12);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(90, 80, 75).text(subtitle, M, y + 28);
    y += 44;
  };
  heading();

  for (const t of tables) {
    const n = t.columns.length;
    // Width by the longest text in each column (capped), scaled to the page.
    const want = t.columns.map((c, i) => Math.min(220, Math.max(40, ...[c, ...t.rows.slice(0, 200).map((r) => r[i] ?? "")].map((v) => doc.setFontSize(8).getTextWidth(v) + 10))));
    const scale = (W - 2 * M) / want.reduce((a, b) => a + b, 0);
    const widths = want.map((w) => w * scale);
    const head = () => {
      doc.setFillColor(...maroon).rect(M, y, W - 2 * M, 18, "F");
      doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(255, 253, 248);
      let x = M;
      t.columns.forEach((c, i) => {
        doc.text(doc.splitTextToSize(c, widths[i]! - 6)[0] ?? "", x + 3, y + 12);
        x += widths[i]!;
      });
      y += 18;
      doc.setFont("helvetica", "normal").setTextColor(33, 14, 10);
    };
    if (tables.length > 1) {
      if (y > H - 80) {
        doc.addPage();
        y = M;
      }
      doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...maroon).text(t.title, M, y + 10);
      y += 18;
    }
    head();
    t.rows.forEach((r, k) => {
      const cells = r.slice(0, n).map((v, i) => doc.setFontSize(8).splitTextToSize(v ?? "", widths[i]! - 6) as string[]);
      const h = Math.max(14, ...cells.map((c) => c.length * 10 + 4));
      if (y + h > H - M) {
        doc.addPage();
        y = M;
        head();
      }
      if (k % 2) doc.setFillColor(250, 247, 239).rect(M, y, W - 2 * M, h, "F");
      let x = M;
      cells.forEach((c, i) => {
        doc.text(c, x + 3, y + 10);
        x += widths[i]!;
      });
      y += h;
    });
    y += 16;
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8).setTextColor(120, 110, 100).text(`${p} of ${pages}`, W - M, H - 14, { align: "right" });
  }
  doc.save(`${fileName}.pdf`);
}
