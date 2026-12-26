import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  Clock,
  ClipboardList,
  FileClock,
  FileSpreadsheet,
  Gauge,
  GraduationCap,
  Hand,
  History,
  LayoutDashboard,
  type LucideIcon,
  MapPin,
  Network,
  Palmtree,
  Receipt,
  Repeat,
  Scale,
  ScrollText,
  ShieldCheck,
  Sun,
  Tablet,
  Timer,
  UserCog,
  Users,
  UsersRound,
  Wallet,
  CalendarClock,
  Layers,
  Contact,
  FolderKanban,
  Lock,
  Server,
} from "lucide-react";
import type { Key } from "./i18n";
import type { Role } from "./session";

export interface NavItem {
  href: string;
  label: Key;
  icon: LucideIcon;
  roles?: Role[];
  /** needs an employee record (own time) */
  self?: boolean;
}

export interface NavGroup {
  label: Key;
  items: NavItem[];
}

const MANAGERS: Role[] = ["team_lead", "hr", "admin"];
const HR: Role[] = ["hr", "admin"];

export const NAV: NavGroup[] = [
  {
    label: "nav.group.me",
    items: [
      { href: "/heute", label: "nav.today", icon: Sun, self: true },
      { href: "/zeiten", label: "nav.times", icon: Clock, self: true },
      { href: "/monat", label: "nav.month", icon: CalendarCheck, self: true },
      { href: "/korrekturen", label: "nav.corrections", icon: FileClock, self: true },
      { href: "/abwesenheiten", label: "nav.absences", icon: Palmtree, self: true },
      { href: "/urlaub", label: "nav.vacation", icon: CalendarRange, self: true },
      { href: "/dienstplan", label: "nav.myShifts", icon: CalendarDays, self: true },
      { href: "/offene-schichten", label: "nav.openShifts", icon: Hand, self: true },
      { href: "/tausch", label: "nav.swaps", icon: Repeat, self: true },
      { href: "/verfuegbarkeit", label: "nav.availability", icon: CalendarClock, self: true },
      { href: "/zeitkonto", label: "nav.account", icon: Gauge, self: true },
      { href: "/projektzeiten", label: "nav.projectTimes", icon: Briefcase, self: true },
    ],
  },
  {
    label: "nav.group.team",
    items: [
      { href: "/uebersicht", label: "nav.dashboard", icon: LayoutDashboard, roles: [...MANAGERS, "payroll"] },
      { href: "/anwesenheit", label: "nav.presence", icon: UsersRound, roles: MANAGERS },
      { href: "/genehmigungen", label: "nav.approvals", icon: CheckCheck, roles: MANAGERS },
      { href: "/kalender", label: "nav.calendar", icon: CalendarRange, roles: MANAGERS },
      { href: "/schichtplanung", label: "nav.shiftPlans", icon: ClipboardList, roles: MANAGERS },
      { href: "/schichtvorlagen", label: "nav.templates", icon: Layers, roles: MANAGERS },
      { href: "/arbeitszeitgesetz", label: "nav.violations", icon: Scale, roles: MANAGERS },
      { href: "/abschluesse", label: "nav.closings", icon: Lock, roles: MANAGERS },
      { href: "/projekte", label: "nav.projects", icon: FolderKanban, roles: MANAGERS },
    ],
  },
  {
    label: "nav.group.hr",
    items: [
      { href: "/mitarbeiter", label: "nav.employees", icon: Users, roles: MANAGERS },
      { href: "/zeitkonten", label: "nav.accounts", icon: Timer, roles: MANAGERS },
      { href: "/urlaubsansprueche", label: "nav.entitlements", icon: Palmtree, roles: HR },
      { href: "/abwesenheitsarten", label: "nav.absenceTypes", icon: ScrollText, roles: HR },
      { href: "/datenschutzanfragen", label: "nav.dataRequests", icon: ShieldCheck, roles: HR },
    ],
  },
  {
    label: "nav.group.payroll",
    items: [
      { href: "/lohnexport", label: "nav.payroll", icon: FileSpreadsheet, roles: [...HR, "payroll"] },
      { href: "/lohnarten", label: "nav.wageTypes", icon: Receipt, roles: [...HR, "payroll"] },
    ],
  },
  {
    label: "nav.group.reports",
    items: [{ href: "/berichte", label: "nav.reports", icon: BarChart3, roles: MANAGERS }],
  },
  {
    label: "nav.group.admin",
    items: [
      { href: "/firma", label: "nav.company", icon: Building2, roles: ["admin"] },
      { href: "/standorte", label: "nav.locations", icon: MapPin, roles: ["admin"] },
      { href: "/abteilungen", label: "nav.departments", icon: Network, roles: ["admin"] },
      { href: "/teams", label: "nav.teams", icon: UsersRound, roles: ["admin"] },
      { href: "/arbeitszeitmodelle", label: "nav.models", icon: Wallet, roles: ["admin"] },
      { href: "/qualifikationen", label: "nav.qualifications", icon: GraduationCap, roles: ["admin"] },
      { href: "/feiertage", label: "nav.holidays", icon: CalendarDays, roles: ["admin"] },
      { href: "/terminals", label: "nav.terminals", icon: Tablet, roles: ["admin"] },
      { href: "/benutzer", label: "nav.members", icon: UserCog, roles: ["admin"] },
      { href: "/kunden", label: "nav.customers", icon: Contact, roles: ["admin", "hr"] },
      { href: "/protokoll", label: "nav.audit", icon: History, roles: HR },
    ],
  },
];

export const PLATFORM_NAV: NavGroup = {
  label: "nav.group.platform",
  items: [
    { href: "/plattform", label: "nav.platform", icon: Gauge, roles: ["platform"] },
    { href: "/plattform/betriebe", label: "nav.platformTenants", icon: Server, roles: ["platform"] },
  ],
};

export function navFor(role: Role, hasEmployee: boolean): NavGroup[] {
  if (role === "platform") return [PLATFORM_NAV];
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => (i.self ? hasEmployee : !i.roles || i.roles.includes(role))),
  })).filter((g) => g.items.length > 0);
}

/** routeAllowed reports whether a role may open a path. Paths outside the
 *  navigation (profile, notifications) are open to every signed-in user;
 *  detail pages follow their list page. The API checks every call again. */
export function routeAllowed(path: string, role: Role, hasEmployee: boolean): boolean {
  // the platform admin has no company: only its own pages and the profile
  if (role === "platform") return path === "/" || path === "/profil" || path === "/plattform" || path.startsWith("/plattform/");
  if (path === "/plattform" || path.startsWith("/plattform/")) return false;
  const first = "/" + (path.split("/")[1] ?? "");
  const known = NAV.some((g) => g.items.some((i) => i.href === first));
  if (!known) return true;
  return navFor(role, hasEmployee).some((g) => g.items.some((i) => i.href === first));
}

/** the landing page after sign-in */
export function homeFor(role: Role, hasEmployee: boolean): string {
  if (role === "platform") return "/plattform";
  if (role === "employee") return "/heute";
  if (role === "payroll") return "/lohnexport";
  return hasEmployee && role === "team_lead" ? "/uebersicht" : "/uebersicht";
}

/** mobile bottom bar: four shortcuts, the rest lives in the sheet */
export function bottomBar(role: Role, hasEmployee: boolean): { href: string; label: Key; short?: Key; icon: LucideIcon }[] {
  if (role === "employee" || (role === "team_lead" && hasEmployee && false)) {
    return [
      { href: "/heute", label: "nav.today", icon: Sun },
      { href: "/zeiten", label: "nav.times", icon: Clock },
      { href: "/abwesenheiten", label: "nav.absences", short: "nav.short.absences", icon: Palmtree },
      { href: "/dienstplan", label: "nav.myShifts", short: "nav.short.myShifts", icon: CalendarDays },
    ];
  }
  if (role === "platform") {
    return [
      { href: "/plattform", label: "nav.platform", icon: Gauge },
      { href: "/plattform/betriebe", label: "nav.platformTenants", icon: Server },
    ];
  }
  if (role === "payroll") {
    return [
      { href: "/uebersicht", label: "nav.dashboard", icon: LayoutDashboard },
      { href: "/lohnexport", label: "nav.payroll", icon: FileSpreadsheet },
      { href: "/lohnarten", label: "nav.wageTypes", icon: Receipt },
    ];
  }
  const items: { href: string; label: Key; short?: Key; icon: LucideIcon }[] = [
    { href: "/uebersicht", label: "nav.dashboard", icon: LayoutDashboard },
    { href: "/genehmigungen", label: "nav.approvals", short: "nav.short.approvals", icon: CheckCheck },
    { href: "/anwesenheit", label: "nav.presence", icon: UsersRound },
  ];
  items.push(hasEmployee ? { href: "/heute", label: "nav.today", icon: Sun } : { href: "/mitarbeiter", label: "nav.employees", icon: Users });
  return items;
}

const ALL_HREFS = [...NAV, PLATFORM_NAV].flatMap((g) => g.items.map((i) => i.href));
const under = (path: string, href: string) => path === href || path.startsWith(href + "/");

/** isActive marks a nav link: the longest matching entry wins, so /plattform is not lit on /plattform/betriebe. */
export function isActive(path: string, href: string): boolean {
  return under(path, href) && !ALL_HREFS.some((h) => h.length > href.length && under(path, h));
}
