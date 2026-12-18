import { describe, expect, it } from "vitest";
import { visibleNav } from "./nav";
import {
  CONNECT_ACCESS_DENIED,
  CONNECT_POLICY,
  can,
  landingPath,
  permissionsFor,
  type Permission,
  type Role,
} from "./permissions";

/**
 * Every cell of TKP Connect's doc 02 §2 matrix (live tabs only).
 * V = can view; "—" = no access.
 */
const MATRIX: Record<string, { overview: boolean; lookup: boolean; lcm: boolean; queue: boolean; log: boolean; scripts: boolean }> = {
  tech_admin: { overview: true, lookup: true, lcm: true, queue: true, log: true, scripts: true },
  tech_team: { overview: true, lookup: true, lcm: true, queue: true, log: true, scripts: true },
  lead_pastor: { overview: true, lookup: true, lcm: true, queue: true, log: true, scripts: true },
  church_admin: { overview: true, lookup: true, lcm: true, queue: true, log: true, scripts: true },
  church_office_admin: { overview: true, lookup: true, lcm: true, queue: true, log: true, scripts: true },
  church_office: { overview: true, lookup: true, lcm: true, queue: true, log: true, scripts: true },
  integration_admin: { overview: true, lookup: true, lcm: true, queue: true, log: true, scripts: true },
  integration_team: { overview: true, lookup: true, lcm: false, queue: true, log: true, scripts: true },
  welcome_lead: { overview: true, lookup: true, lcm: true, queue: false, log: false, scripts: false },
  welcome_team: { overview: true, lookup: true, lcm: false, queue: false, log: false, scripts: false },
  tkp_member: { overview: false, lookup: false, lcm: false, queue: false, log: false, scripts: false },
};

const KEY: Record<keyof (typeof MATRIX)[string], Permission> = {
  overview: "welcome.overview.view",
  lookup: "welcome.lookup.view",
  lcm: "welcome.lcm.view",
  queue: "connect.queue.view",
  log: "connect.log.view",
  scripts: "connect.scripts.view",
};

describe("doc 02 access matrix", () => {
  for (const [role, row] of Object.entries(MATRIX)) {
    for (const [col, expected] of Object.entries(row)) {
      it(`${role} · ${col} → ${expected ? "V" : "—"}`, () => {
        expect(can(role as Role, KEY[col as keyof typeof KEY])).toBe(expected);
      });
    }
  }
});

describe("doc 02 Connect rules", () => {
  it("AC-01 scope: whole-team roles see all, team admins their team, others their own", () => {
    expect(CONNECT_POLICY.tech_admin?.scope).toBe("all");
    expect(CONNECT_POLICY.tech_team?.scope).toBe("all");
    expect(CONNECT_POLICY.lead_pastor?.scope).toBe("all");
    expect(CONNECT_POLICY.church_admin?.scope).toBe("all");
    expect(CONNECT_POLICY.church_office_admin?.scope).toBe("team");
    expect(CONNECT_POLICY.integration_admin?.scope).toBe("team");
    expect(CONNECT_POLICY.church_office?.scope).toBe("mine");
    expect(CONNECT_POLICY.integration_team?.scope).toBe("mine");
  });

  it("AC-02 assign: Tech Team never assigns; team admins only within their team", () => {
    expect(CONNECT_POLICY.tech_team?.assignTeams).toEqual([]);
    expect(CONNECT_POLICY.church_office_admin?.assignTeams).toEqual(["church_office"]);
    expect(CONNECT_POLICY.integration_admin?.assignTeams).toEqual(["integration"]);
    expect(CONNECT_POLICY.lead_pastor?.assignTeams).toHaveLength(2);
  });

  it("Tech Team and Church Admin read all but never save", () => {
    expect(CONNECT_POLICY.tech_team?.savesOwn).toBe(false);
    expect(CONNECT_POLICY.church_admin?.savesOwn).toBe(false);
    expect(CONNECT_POLICY.tech_admin?.savesOwn).toBe(true);
  });

  it("keeps the exact Access Denied wording", () => {
    expect(CONNECT_ACCESS_DENIED).toBe("Access Denied, restricted to the church office or integration team members only");
  });
});

describe("landing and navigation", () => {
  it("roles that see the Welcome Overview land there; TKP Member lands on Member Home", () => {
    expect(landingPath("welcome_team")).toBe("/welcome");
    expect(landingPath("integration_team")).toBe("/welcome");
    expect(landingPath("tkp_member")).toBe("/home");
  });

  it("FI-07: a Welcome Team member sees Overview and Guest Lookup (plus QR codes, PRD 5.8)", () => {
    const perms = permissionsFor(["welcome_team"]);
    const nav = visibleNav((p) => perms.has(p));
    expect(nav.map((g) => g.id)).toEqual(["welcome", "documents"]);
    expect(nav[0]?.tabs?.map((t) => t.label)).toEqual(["Overview", "Guest Lookup", "QR Codes"]);
  });

  it("M7 QR codes (PRD 5.8): admins and the integration lead manage, the welcome team prints, the pastor sees counts", () => {
    for (const r of ["tech_admin", "church_admin", "integration_admin"] as Role[]) expect(can(r, "qr.manage")).toBe(true);
    for (const r of ["welcome_lead", "welcome_team"] as Role[]) {
      expect(can(r, "qr.print")).toBe(true);
      expect(can(r, "qr.manage")).toBe(false);
    }
    for (const r of ["lead_pastor", "tech_team"] as Role[]) {
      expect(can(r, "qr.view")).toBe(true);
      expect(can(r, "qr.print")).toBe(false);
    }
    for (const r of ["church_office_admin", "church_office", "integration_team", "tkp_member"] as Role[]) expect(can(r, "qr.view")).toBe(false);
  });

  it("M7 duplicates (PRD W-14): the admins and the welcome lead merge; Tech Team only sees the list", () => {
    for (const r of ["tech_admin", "church_admin", "integration_admin", "welcome_lead"] as Role[]) expect(can(r, "welcome.duplicates.merge")).toBe(true);
    expect(can("tech_team", "welcome.duplicates.view")).toBe(true);
    expect(can("tech_team", "welcome.duplicates.merge")).toBe(false);
    for (const r of ["lead_pastor", "welcome_team", "church_office_admin", "integration_team", "tkp_member"] as Role[]) expect(can(r, "welcome.duplicates.view")).toBe(false);
  });

  it("M7 Reports hub (PRD PL-4, PL-5): everyone who sees LCM sees it; leadership and the admins share", () => {
    for (const r of ["tech_admin", "church_admin", "integration_admin", "welcome_lead", "lead_pastor"] as Role[]) expect(can(r, "reports.share")).toBe(true);
    for (const r of ["tech_team", "church_office_admin"] as Role[]) {
      expect(can(r, "reports.view")).toBe(true);
      expect(can(r, "reports.share")).toBe(false);
    }
    for (const r of ["welcome_team", "church_office", "integration_team", "tkp_member"] as Role[]) expect(can(r, "reports.view")).toBe(false);
  });

  it("M7 import wizard (PRD W-16): the admins import both kinds; the Welcome Lead imports guest entries", () => {
    for (const r of ["tech_admin", "church_admin", "integration_admin"] as Role[]) {
      expect(can(r, "welcome.import")).toBe(true);
      expect(can(r, "welcome.import.followups")).toBe(true);
    }
    expect(can("welcome_lead", "welcome.import")).toBe(true);
    expect(can("welcome_lead", "welcome.import.followups")).toBe(false);
    for (const r of ["tech_team", "lead_pastor", "welcome_team", "church_office_admin", "integration_team", "tkp_member"] as Role[]) expect(can(r, "welcome.import")).toBe(false);
  });

  it("M6: Tech Admin and Church Admin land on the dashboard", () => {
    expect(landingPath("tech_admin")).toBe("/dashboard");
    expect(landingPath("church_admin")).toBe("/dashboard");
    expect(landingPath("lead_pastor")).toBe("/welcome");
  });

  it("M6: the Admin group follows its tabs; Tech Team sees only the audit log", () => {
    const nav = (role: Role) => {
      const perms = permissionsFor([role]);
      return visibleNav((p) => perms.has(p)).find((g) => g.id === "admin");
    };
    expect(nav("tech_admin")?.tabs?.map((t) => t.label)).toEqual(["Audit Log", "Settings"]);
    expect(nav("tech_team")?.tabs?.map((t) => t.label)).toEqual(["Audit Log"]);
    expect(nav("tech_team")?.to).toBe("/admin/audit");
    expect(nav("lead_pastor")).toBeUndefined();
  });

  it("M7: Church Admin keeps services and the cell map (now under Cell Mgt); the integration lead keeps the cell map", () => {
    const nav = (role: Role) => {
      const perms = permissionsFor([role]);
      return visibleNav((p) => perms.has(p)).find((g) => g.id === "cell-mgt");
    };
    expect(nav("church_admin")?.tabs?.map((t) => t.label)).toEqual(["Cells and ZIPs", "Services"]);
    expect(nav("church_admin")?.to).toBe("/cell-mgt/cells");
    expect(nav("integration_admin")?.tabs?.map((t) => t.label)).toEqual(["Cells and ZIPs"]);
    for (const r of ["tech_team", "lead_pastor", "church_office_admin", "integration_team", "welcome_lead", "welcome_team"] as Role[]) {
      expect(can(r, "config.cells")).toBe(false);
      expect(can(r, "config.services")).toBe(false);
    }
    expect(can("integration_admin", "config.services")).toBe(false);
  });

  it("M6: only Tech Admin manages users and settings", () => {
    for (const r of ["tech_team", "lead_pastor", "church_admin", "church_office_admin", "integration_admin"] as Role[]) {
      expect(can(r, "admin.users")).toBe(false);
      expect(can(r, "admin.settings")).toBe(false);
    }
    expect(can("tech_admin", "admin.users")).toBe(true);
    expect(can("tech_admin", "admin.settings")).toBe(true);
  });

  it("doc 02 §3: later modules shown only to the agreed roles", () => {
    expect(can("church_office", "belong.view")).toBe(true);
    expect(can("church_office", "grow.view")).toBe(false);
    expect(can("integration_admin", "belong.view")).toBe(false);
    expect(can("tkp_member", "transform.view")).toBe(true);
  });

  it("M8 Grow: the Registrar owns it; Church Admin views and exports; authors and graders see their own classes only", () => {
    const grow = (r: Role) => (["learn.view", "learn.all", "learn.manage", "learn.author", "learn.export"] as Permission[]).filter((p) => can(r, p));
    expect(grow("registrar")).toEqual(["learn.view", "learn.all", "learn.manage", "learn.author", "learn.export"]);
    expect(grow("tech_admin")).toEqual(["learn.view", "learn.all", "learn.manage", "learn.author", "learn.export"]);
    expect(grow("church_admin")).toEqual(["learn.view", "learn.all", "learn.export"]);
    expect(grow("tech_team")).toEqual(["learn.view", "learn.all"]);
    expect(grow("course_author")).toEqual(["learn.view", "learn.author"]);
    expect(grow("grader")).toEqual(["learn.view"]);
    for (const r of ["lead_pastor", "church_office", "welcome_lead", "tkp_member"] as Role[]) expect(grow(r)).toEqual([]);
    expect(landingPath("registrar")).toBe("/grow");
    expect(landingPath("course_author")).toBe("/grow");
    // Members keep the Grow group (its "coming" page) but no Learn admin tabs.
    const member = visibleNav((p) => can("tkp_member", p)).find((g) => g.id === "grow");
    expect(member?.tabs).toEqual([]);
    const registrar = visibleNav((p) => can("registrar", p)).find((g) => g.id === "grow");
    expect(registrar?.tabs?.map((t) => t.label)).toEqual(["Dashboard", "Classes", "Certificates", "Drop-Off Report"]);
    const teacher = visibleNav((p) => can("course_author", p)).find((g) => g.id === "grow");
    expect(teacher?.tabs?.map((t) => t.label)).toEqual(["Dashboard", "Classes", "Certificates"]);
  });

  it("M9 Care: coordinators, Church Admin and Tech Admin moderate; Tech Team looks; private requests for coordinators only", () => {
    const care = (r: Role) => (["prayer.view", "prayer.moderate", "prayer.private", "prayer.settings"] as Permission[]).filter((p) => can(r, p));
    expect(care("prayer_coordinator")).toEqual(["prayer.view", "prayer.moderate", "prayer.private"]);
    expect(care("church_admin")).toEqual(["prayer.view", "prayer.moderate", "prayer.settings"]);
    expect(care("tech_admin")).toEqual(["prayer.view", "prayer.moderate", "prayer.settings"]);
    expect(care("tech_team")).toEqual(["prayer.view"]);
    for (const r of ["lead_pastor", "welcome_lead", "registrar", "tkp_member"] as Role[]) expect(care(r)).toEqual([]);
    expect(landingPath("prayer_coordinator")).toBe("/care");
    const mod = visibleNav((p) => can("prayer_coordinator", p)).find((g) => g.id === "care");
    expect(mod?.tabs?.map((t) => t.label)).toEqual(["Prayer Wall", "Private Requests"]);
    const member = visibleNav((p) => can("tkp_member", p)).find((g) => g.id === "care");
    expect(member?.tabs).toEqual([]);
  });

  it("M9 Serve: the pastoral team reviews projects; Tech Team looks; a Project Lead manages their own", () => {
    const serve = (r: Role) => (["projects.view", "projects.all", "projects.review", "projects.lead"] as Permission[]).filter((p) => can(r, p));
    for (const r of ["tech_admin", "church_admin", "lead_pastor"] as Role[]) expect(serve(r)).toEqual(["projects.view", "projects.all", "projects.review"]);
    expect(serve("tech_team")).toEqual(["projects.view", "projects.all"]);
    expect(serve("project_lead")).toEqual(["projects.view", "projects.lead"]);
    for (const r of ["welcome_lead", "registrar", "prayer_coordinator", "tkp_member"] as Role[]) expect(serve(r)).toEqual([]);
    expect(landingPath("project_lead")).toBe("/serve");
    expect(visibleNav((p) => can("tkp_member", p)).find((g) => g.id === "serve")?.tabs).toEqual([]);
  });

  it("M10 Events: admins manage every event; a Department Leader runs their own; the Lead Pastor sees totals", () => {
    const ev = (r: Role) => (["events.view", "events.all", "event.create", "event.manage", "event.template", "event.view_summary"] as Permission[]).filter((p) => can(r, p));
    for (const r of ["tech_admin", "church_admin"] as Role[]) expect(ev(r)).toEqual(["events.view", "events.all", "event.create", "event.manage", "event.template"]);
    expect(ev("tech_team")).toEqual(["events.view", "events.all"]);
    expect(ev("lead_pastor")).toEqual(["events.view", "event.view_summary"]);
    expect(ev("department_leader")).toEqual(["events.view", "event.create"]);
    expect(ev("event_team")).toEqual(["events.view"]);
    for (const r of ["welcome_lead", "registrar", "prayer_coordinator", "project_lead", "tkp_member"] as Role[]) expect(ev(r)).toEqual([]);
    expect(landingPath("department_leader")).toBe("/events");
    expect(landingPath("event_team")).toBe("/events");
    expect(visibleNav((p) => can("event_team", p)).map((g) => g.id)).toEqual(["events", "documents"]);
  });
});

