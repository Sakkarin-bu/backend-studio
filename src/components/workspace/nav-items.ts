import { Braces, Database, Network, ShieldCheck, type LucideIcon } from "@/components/ui/icons";
import type { StudioView } from "@/types/studio";
import { UI_TEXT, type Lang } from "@/lib/i18n";

export interface NavItem {
  id: StudioView;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  kbd: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "er",
    label: "ER & Schema",
    shortLabel: "Schema",
    description: "Visual tables, keys, relationships",
    icon: Network,
    kbd: "1",
  },
  {
    id: "api",
    label: "API & Requests",
    shortLabel: "API",
    description: "Routes, runner, live responses",
    icon: Braces,
    kbd: "2",
  },
  {
    id: "rbac",
    label: "RBAC & Security",
    shortLabel: "RBAC",
    description: "Policy matrix, JWT, IDOR probes",
    icon: ShieldCheck,
    kbd: "3",
  },
  {
    id: "data",
    label: "Live Data & SQL",
    shortLabel: "Data",
    description: "Rows, queries, referential actions",
    icon: Database,
    kbd: "4",
  },
];

export function navItemsFor(lang: Lang): NavItem[] {
  const t = UI_TEXT[lang].nav;
  return NAV_ITEMS.map((item) => ({
    ...item,
    label: t[item.id].label,
    shortLabel: t[item.id].short,
    description: t[item.id].desc,
  }));
}

export function navItemFor(view: StudioView, lang: Lang = "en"): NavItem {
  const items = navItemsFor(lang);
  return items.find((item) => item.id === view) ?? items[0];
}
