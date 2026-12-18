import type { DocKind, DocStatus } from "@/features/documents/doc-types";
import type { Attachment } from "@/lib/attachments";

export type DocRecord = {
  id: string;
  section: string;
  title: string;
  kind: DocKind;
  description: string;
  version: string;
  file: Attachment;
  status: DocStatus;
  uploadedById: string;
  uploadedAt: string;
  updatedAt: string;
  reviewedById: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
};

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/** Wraps text to about `width` characters a line. */
function wrap(text: string, width = 88): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      if (line && (line + " " + word).length > width) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out;
}

/** A small one-page PDF (Helvetica, ASCII text), so the sample SOPs open in the preview. */
export function samplePdf(title: string, body: string): { url: string; size: number } {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const lines = wrap(body).slice(0, 50);
  const stream = [
    "BT",
    "/F1 18 Tf",
    "72 720 Td",
    `(${esc(title)}) Tj`,
    "/F2 10 Tf",
    "0 -14 Td",
    "(The King's Palace - Standard Operating Procedure) Tj",
    "/F2 11 Tf",
    "14 TL",
    "0 -14 Td",
    ...lines.map((l) => `T* (${esc(l)}) Tj`),
    "ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { url: `data:application/pdf;base64,${btoa(pdf)}`, size: pdf.length };
}

function file(name: string, title: string, body: string): Attachment {
  const { url, size } = samplePdf(title, body);
  return { name, size, type: "application/pdf", url };
}

type Seed = Omit<DocRecord, "id" | "file" | "updatedAt" | "reviewedById" | "reviewedAt" | "reviewNote" | "status"> & { body: string; status?: DocStatus; reviewNote?: string };

const SEEDS: Seed[] = [
  {
    section: "welcome",
    title: "Welcoming First-Time Guests",
    kind: "sop",
    description: "How the welcome team greets a guest, fills in the card and hands over to Connect.",
    version: "2.0",
    uploadedById: "u04",
    uploadedAt: ago(60),
    body: "1. Be at your post 30 minutes before the service starts.\n2. Greet every guest by name once you know it, and offer a welcome card or the QR code.\n3. Help them fill in the card if they want; never insist on a phone number.\n4. Walk them to a seat. Do not leave them at the door.\n5. After the service, enter every card in TKP Hub the same day, so Connect can call within 48 hours.\n6. Hand paper cards to the Church Office in the sealed envelope.",
  },
  {
    section: "connect",
    title: "First Follow-Up Call",
    kind: "sop",
    description: "The 48-hour call: what to say, what to record and when to close a journey.",
    version: "1.3",
    uploadedById: "u04",
    uploadedAt: ago(45),
    body: "1. Call within 48 hours of the visit. Use the script for the guest's phase.\n2. If there is no answer, leave one short voicemail and try again the next day at a different time.\n3. After every call, record the outcome, the call length and a Conversation Summary of at least 20 characters.\n4. Prayer requests go to the Prayer Coordinators the same day.\n5. Close the journey only with Feedback that says why.",
  },
  {
    section: "mgt",
    title: "Asset Checks and Tagging",
    kind: "sop",
    description: "Tagging new assets, the quarterly check and what to do when something is missing.",
    version: "1.0",
    uploadedById: "u52",
    uploadedAt: ago(30),
    body: "1. Every asset over $200 gets a tag before it is used. Add it to the Asset Register with its location and who looks after it.\n2. The quarterly check is scheduled in Management 360. Each department checks its own assets before the deadline.\n3. Mark each asset Found, Damaged, Missing or Other, with a note for anything but Found.\n4. A missing asset opens an incident automatically. Tell your HOD the same day.\n5. Transfers between departments need the receiving HOD to accept them.",
  },
  {
    section: "mgt",
    title: "Reporting an Incident",
    kind: "policy",
    description: "What counts as an incident, how fast to report it and who deals with it.",
    version: "1.1",
    uploadedById: "u51",
    uploadedAt: ago(20),
    body: "Report any injury, safeguarding concern, damage, theft or near miss in Management 360 within 24 hours. Safeguarding concerns are reported straight away and also to the Senior Pastor.\nThe COO or a sub-admin triages each report, sets the severity and names the people who deal with it. Those people are told in TKP Hub. Close an incident only when the follow-up is done and noted.",
  },
  {
    section: "finance",
    title: "Counting and Banking the Offering",
    kind: "sop",
    description: "Two counters, the count sheet and the bank deposit.",
    version: "3.0",
    uploadedById: "u04",
    uploadedAt: ago(90),
    body: "1. Two unrelated counters, both approved by the Finance Team, count together. Never alone.\n2. Count in the counting room with the door closed. Record cash and cheques on the count sheet; both counters sign it.\n3. Seal the money in a numbered tamper bag and log the bag number.\n4. Deposit the next working day. Record the deposit in Finance with the bag number.\n5. Any difference over $5 is reported to the Church Administrator.",
  },
  {
    section: "hop",
    title: "168 Hours of Praise Duty Manager Checklist",
    kind: "form",
    description: "The checklist a Duty Manager works through at the start and end of a shift.",
    version: "1.0",
    uploadedById: "u04",
    uploadedAt: ago(12),
    body: "Start of shift: clock in on the roster. Check the sound desk, lights and the prayer room. Confirm the next two slots are covered and call anyone who hasn't confirmed.\nDuring the shift: keep the sign-in sheet. Log any problem in the shift notes.\nEnd of shift: hand over to the next Duty Manager in person. Clock out.",
  },
  {
    section: "care",
    title: "Prayer Wall Moderation",
    kind: "guide",
    description: "What to approve, what to edit and what to send to a pastor.",
    version: "0.9",
    uploadedById: "u04",
    uploadedAt: ago(3),
    status: "pending",
    body: "Approve requests that are respectful and don't name other people without their consent. Remove surnames and phone numbers. Anything about self-harm, abuse or a crisis goes to a pastor the same day and is not posted.",
  },
  {
    section: "mgt",
    title: "Vehicle Use and Fuel Log",
    kind: "form",
    description: "Booking the church bus and keeping the fuel log.",
    version: "1.0",
    uploadedById: "u52",
    uploadedAt: ago(2),
    status: "pending",
    body: "Book the bus in the TKP 360 Calendar at least 3 days ahead. Only approved drivers may drive it. Record the mileage at the start and end of each trip and every fuel purchase, with the receipt.",
  },
  {
    section: "welcome",
    title: "Guest Card Storage",
    kind: "policy",
    description: "How long paper guest cards are kept.",
    version: "0.1",
    uploadedById: "u04",
    uploadedAt: ago(15),
    status: "rejected",
    reviewNote: "Please add the shredding step and who holds the key to the cabinet.",
    body: "Paper guest cards are kept in the locked cabinet in the Church Office for 90 days after they are entered in TKP Hub.",
  },
];

export function seedDocuments(): DocRecord[] {
  return SEEDS.map((d, i) => {
    const status = d.status ?? "approved";
    const reviewedAt = status === "pending" ? null : new Date(Date.parse(d.uploadedAt) + DAY).toISOString();
    const name = `${d.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}.pdf`;
    return {
      id: `doc-${i + 1}`,
      section: d.section,
      title: d.title,
      kind: d.kind,
      description: d.description,
      version: d.version,
      file: file(name, d.title, d.body),
      status,
      uploadedById: d.uploadedById,
      uploadedAt: d.uploadedAt,
      updatedAt: d.uploadedAt,
      reviewedById: status === "pending" ? null : "u50",
      reviewedAt,
      reviewNote: d.reviewNote ?? null,
    };
  });
}
