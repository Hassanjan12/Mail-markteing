"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Megaphone, Users, ClipboardCheck, Inbox, BellRing, Ban, Activity, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

// Daily use first; the rest is only needed now and then.
const items = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/review", label: "Approve emails", icon: ClipboardCheck },
  { href: "/inbox", label: "Replies", icon: Inbox },
  { href: "/follow-ups", label: "Reminders", icon: BellRing },
  { href: "/campaigns", label: "Search businesses", icon: Megaphone },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/leads", label: "All businesses", icon: Users, minor: true },
  { href: "/opt-outs", label: "Do not contact", icon: Ban, minor: true },
  { href: "/health", label: "System status", icon: Activity, minor: true },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto p-2 md:flex-col md:p-3">
      {items.map(({ href, label, icon: Icon, minor }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm",
              active ? "bg-slate-900 text-white" : minor ? "text-slate-400 hover:bg-slate-100" : "text-slate-700 hover:bg-slate-100",
            )}
          >
            <Icon size={16} /> {label}
          </Link>
        );
      })}
    </nav>
  );
}
