"use client";

import type { JSX } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronLeft,
  CloudDownload,
  FolderSync,
  Images,
  LayoutGrid,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
} from "lucide-react";
import type { SidebarProps } from "@/types/components";

export function Sidebar({
  collapsed,
  onToggleCollapse,
  stats,
}: SidebarProps): JSX.Element {
  const pathname = usePathname();

  const navItems = [
    { href: "/", label: "Face Search", icon: LayoutGrid },
    { href: "/photos", label: "Gallery", icon: Images },
    { href: "/favorites", label: "Favorites", icon: Star },
    { href: "/people", label: "People", icon: Users },
    { href: "/google-photos", label: "Google Photos", icon: CloudDownload },
    { href: "/library", label: "Photo Library", icon: FolderSync },
  ];

  return (
    <aside
      className={`relative flex shrink-0 flex-col border-b border-white/[0.08] bg-[#111214] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r ${
        collapsed ? "lg:w-[76px]" : "lg:w-[252px]"
      }`}
    >
      {/* Top Brand Header */}
      <div className="flex items-center gap-3 overflow-hidden border-b border-white/[0.06] px-[18px] py-4">
        <Link
          href="/"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-950/50"
        >
          <Sparkles className="h-5 w-5" />
        </Link>
        <div
          className={`min-w-0 overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            collapsed
              ? "lg:max-w-0 lg:opacity-0"
              : "lg:max-w-[160px] lg:opacity-100"
          }`}
        >
          <p className="truncate text-base font-bold leading-tight text-zinc-50">
            KwikPic
          </p>
          <p className="truncate text-xs text-zinc-400">Face Studio</p>
        </div>
      </div>

      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#18191c] text-zinc-300 shadow-md transition hover:bg-zinc-800 hover:text-zinc-100 lg:absolute lg:-right-4 lg:top-5 lg:z-20 lg:inline-flex"
      >
        <ChevronLeft
          className={`h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            collapsed ? "rotate-180" : "rotate-0"
          }`}
        />
      </button>

      {/* Navigation Links */}
      <nav className="flex gap-2 p-3 lg:flex-1 lg:flex-col">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? item.label : undefined}
              className={`flex flex-1 items-center justify-between overflow-hidden rounded-xl border py-2.5 text-sm font-medium transition-[padding,background-color,border-color,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:flex-initial ${
                collapsed ? "px-3.5 lg:px-[17px]" : "px-3.5"
              } ${
                isActive
                  ? "border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-400 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.08)]"
                  : "border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
              }`}
            >
              <span className="flex min-w-0 items-center">
                <Icon className="h-4 w-4 shrink-0" />
                <span
                  className={`overflow-hidden whitespace-nowrap transition-[max-width,margin,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    collapsed
                      ? "ml-3 lg:ml-0 lg:max-w-0 lg:opacity-0"
                      : "ml-3 lg:max-w-[160px] lg:opacity-100"
                  }`}
                >
                  {item.label}
                </span>
              </span>
              {isActive && (
                <span
                  className={`h-2 w-2 shrink-0 rounded-full bg-emerald-400 transition-opacity duration-200 ${
                    collapsed ? "lg:opacity-0" : "opacity-100"
                  }`}
                />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom-Left Corner Summary Card (shared across all routes) */}
      <div
        className={`overflow-hidden border-t border-white/[0.06] transition-[max-height,padding,opacity,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          collapsed
            ? "lg:max-h-0 lg:border-t-0 lg:p-0 lg:opacity-0"
            : "p-4 lg:max-h-48 lg:opacity-100"
        }`}
      >
        <div className="min-w-[220px] whitespace-nowrap rounded-xl border border-white/[0.06] bg-zinc-950/60 p-3 text-xs">
          <div className="flex items-center justify-between text-zinc-400">
            <span>Indexed Photos</span>
            <span className="font-mono font-semibold text-zinc-200">
              {stats?.photo_count ?? 0}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-zinc-400">
            <span>Indexed Faces</span>
            <span className="font-mono font-semibold text-zinc-200">
              {stats?.face_count ?? 0}
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 border-t border-white/[0.06] pt-2.5 text-[11px] text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>100% Local · CoreML</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
