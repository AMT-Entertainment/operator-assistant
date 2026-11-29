import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { AppProvider, useApp } from "./state/store";
import { TopBar } from "./components/TopBar";
import { LeftRail } from "./components/LeftRail";
import { BottomDock } from "./components/BottomDock";
import { ChatWorkspace } from "./components/ChatWorkspace";
import { ToolsView } from "./components/ToolsView";
import { DataBrowser } from "./components/DataBrowser";
import { FavoritesView, HistoryView } from "./components/HistoryFavorites";
import { SettingsView } from "./components/SettingsView";
import { GuidedFormModal } from "./components/GuidedFormModal";
import { SetupWizard } from "./components/SetupWizard";

const Shell: React.FC = () => {
  const { activePage, setActivePage, showWizard, toasts, dismissToast } = useApp();
  const [browserTargetFile, setBrowserTargetFile] = useState<string | null>(null);

  const handleOpenSourceInBrowser = (relPath: string) => {
    setBrowserTargetFile(relPath);
    setActivePage("data");
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <TopBar />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftRail />

        <main className="flex-1 min-w-0 min-h-0 overflow-hidden bg-[var(--bg-canvas)]">
          {activePage === "chat" && (
            <ChatWorkspace onOpenSourceInBrowser={handleOpenSourceInBrowser} />
          )}
          {activePage === "tools" && (
            <ToolsView onOpenSourceInBrowser={handleOpenSourceInBrowser} />
          )}
          {activePage === "data" && <DataBrowser initialFile={browserTargetFile} />}
          {activePage === "history" && <HistoryView />}
          {activePage === "favorites" && <FavoritesView />}
          {activePage === "settings" && <SettingsView />}
        </main>
      </div>

      <BottomDock />

      <GuidedFormModal />
      {showWizard && <SetupWizard />}

      {/* Toasts */}
      <div
        aria-live="polite"
        className="fixed top-20 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto anim-toast-enter rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 shadow-lg flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-sm font-medium">
              {toast.level === "error" || toast.level === "warn" ? (
                <AlertCircle className="h-5 w-5 text-[var(--status-warn)] shrink-0" />
              ) : toast.level === "ok" ? (
                <CheckCircle2 className="h-5 w-5 text-[var(--status-ok)] shrink-0" />
              ) : (
                <Info className="h-5 w-5 text-[var(--accent)] shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(toast.id)}
              className="h-7 w-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
