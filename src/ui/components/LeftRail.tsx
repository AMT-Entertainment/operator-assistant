import React from "react";
import {
  MessageSquarePlus,
  Wrench,
  History,
  Star,
  FolderSearch,
  Settings,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useApp, type ActivePage } from "../state/store";

export const LeftRail: React.FC = () => {
  const {
    t,
    activePage,
    setActivePage,
    railExpanded,
    setRailExpanded,
    newChat,
    settings,
  } = useApp();

  const gloveMinH = settings.appearance.gloveMode ? "min-h-[56px]" : "min-h-[48px]";

  const navItems: Array<{
    id: ActivePage | "new";
    label: string;
    icon: React.FC<{ className?: string }>;
    onClick: () => void;
    active: boolean;
  }> = [
    {
      id: "new",
      label: t("nav.newChat"),
      icon: MessageSquarePlus,
      onClick: () => newChat(),
      active: activePage === "chat",
    },
    {
      id: "tools",
      label: t("nav.tools"),
      icon: Wrench,
      onClick: () => setActivePage("tools"),
      active: activePage === "tools",
    },
    {
      id: "history",
      label: t("nav.history"),
      icon: History,
      onClick: () => setActivePage("history"),
      active: activePage === "history",
    },
    {
      id: "favorites",
      label: t("nav.favorites"),
      icon: Star,
      onClick: () => setActivePage("favorites"),
      active: activePage === "favorites",
    },
    {
      id: "data",
      label: t("nav.dataBrowser"),
      icon: FolderSearch,
      onClick: () => setActivePage("data"),
      active: activePage === "data",
    },
    {
      id: "settings",
      label: t("nav.settings"),
      icon: Settings,
      onClick: () => setActivePage("settings"),
      active: activePage === "settings",
    },
  ];

  return (
    <aside
      aria-label="Primary Navigation"
      className={`shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col justify-between gap-2 p-2 overflow-y-auto transition-[width] duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] ${
        railExpanded ? "w-[260px]" : "w-[72px]"
      }`}
    >
      <nav className="flex flex-col gap-1.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isNew = item.id === "new";
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-label={item.label}
              aria-current={item.active ? "page" : undefined}
              title={!railExpanded ? item.label : undefined}
              className={`group flex items-center gap-3 rounded-xl px-3 ${gloveMinH} transition-colors duration-[160ms] cursor-pointer ${
                item.active
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] font-semibold border border-[var(--accent)]"
                  : isNew
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:border-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] border border-transparent"
              }`}
            >
              <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
              <span
                className={`text-sm whitespace-nowrap overflow-hidden transition-opacity duration-[160ms] ${
                  railExpanded ? "opacity-100 delay-[80ms]" : "opacity-0 w-0"
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={() => setRailExpanded(!railExpanded)}
        aria-expanded={railExpanded}
        aria-label={railExpanded ? t("nav.collapseMenu") : t("nav.expandMenu")}
        className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] min-h-[48px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        {railExpanded ? (
          <>
            <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-xs font-medium whitespace-nowrap">{t("nav.collapseMenu")}</span>
          </>
        ) : (
          <ChevronRight className="h-5 w-5 shrink-0" aria-hidden="true" />
        )}
      </button>
    </aside>
  );
};
