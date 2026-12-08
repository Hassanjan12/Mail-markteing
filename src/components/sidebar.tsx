"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Megaphone, Users, ClipboardCheck, Inbox, BellRing, Ban, Activity, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

const items = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/leads", label: "Leads", icon: Users },
  { href: "/review", label: "Review Queue", icon: ClipboardCheck },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/follow-ups", label: "Follow-ups", icon: BellRing },
  { href: "/opt-outs", label: "Opt-outs", icon: Ban },
  { href: "/health", label: "System Health", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto p-2 md:flex-col md:p-3">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm",
              active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100",
            )}
          >
            <Icon size={16} /> {label}
          </Link>
        );
      })}
    </nav>
  );
}
