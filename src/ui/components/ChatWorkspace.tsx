import React, { useEffect, useRef } from "react";
import { Check, WifiOff } from "lucide-react";
import { getChatGreeting } from "../i18n/greetings";
import { useApp } from "../state/store";
import { ResultCard } from "./ResultCard";

interface ChatWorkspaceProps {
  onOpenSourceInBrowser: (relPath: string) => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({ onOpenSourceInBrowser }) => {
  const {
    t,
    settings,
    messages,
    streamingText,
    activeToolTraces,
    isGenerating,
    activeMachine,
    greetingIndex,
    isOffline,
    modelAvailability,
  } = useApp();

  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, streamingText]);

  const showOfflineBanner =
    settings.network.offlineMode || isOffline || modelAvailability?.reachable === false;

  const padClass = settings.appearance.density === "compact" ? "p-3.5 pb-24" : "px-6 py-4 pb-24";
  const rotatingGreeting = getChatGreeting(settings.general.language, greetingIndex);

  return (
    <div className={`h-full overflow-y-auto ${padClass}`}>
      <div className="mx-auto max-w-4xl min-h-full flex flex-col">
        {showOfflineBanner && (
          <div
            role="status"
            className="mb-4 rounded-xl border border-[var(--status-warn)] bg-amber-500/10 px-4 py-2.5 flex items-center gap-3 text-sm font-medium text-[var(--status-warn)]"
          >
            <WifiOff className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t("chat.offlineBanner")}</span>
          </div>
        )}

        {messages.length === 0 && !isGenerating ? (
          <div className="relative flex-1 flex flex-col items-center justify-center text-center py-8 px-4 overflow-hidden">
            {/* Subtle theme-colored background Mexpol logo mark */}
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 flex items-center justify-center"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-64 h-64 sm:w-80 sm:h-80 opacity-[0.10]"
                fill="none"
              >
                <path
                  d="M4 18V6L12 13L20 6V18"
                  stroke="var(--accent)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M8.5 18L12 14.5L15.5 18"
                  stroke="var(--accent-secondary)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            {/* Clean Foreground AI Chatbot Identity + Rotating Prompt */}
            <div className="relative z-10 max-w-xl mx-auto flex flex-col items-center space-y-4">
              <div
                className="h-16 w-16 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-center shadow-sm"
                aria-hidden="true"
              >
                <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none">
                  <path
                    d="M4 18V6L12 13L20 6V18"
                    stroke="var(--accent)"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8.5 18L12 14.5L15.5 18"
                    stroke="var(--accent-secondary)"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[var(--accent)] tracking-wide">
                  {t("byMexpol")}
                  {activeMachine !== "ALL" ? ` · Mexpol ${activeMachine}` : ""}
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
                  {t("appName")}
                </h1>
              </div>

              <p
                data-testid="chat-rotating-greeting"
                className="text-base sm:text-xl font-medium text-[var(--text-secondary)] leading-relaxed max-w-lg text-balance"
              >
                {rotatingGreeting}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {messages.map((msg, idx) => {
              if (msg.role === "user") {
                return (
                  <div
                    key={msg.id}
                    className="anim-msg-enter flex justify-end"
                  >
                    <div className="max-w-[82%] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-5 py-3.5 space-y-2">
                      {msg.imageDataUrl && (
                        <img
                          src={msg.imageDataUrl}
                          alt="Operator upload"
                          className="max-h-52 rounded-xl border border-[var(--border-hairline)] object-contain"
                        />
                      )}
                      <p className="text-base font-medium text-[var(--text-primary)] whitespace-pre-wrap">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                );
              }

              const prevUserMsg =
                [...messages.slice(0, idx)].reverse().find((m) => m.role === "user")?.text ?? "";

              return (
                <div key={msg.id} className="max-w-[94%] anim-msg-enter" style={{ animationDelay: "80ms" }}>
                  <ResultCard
                    message={msg}
                    previousQuestion={prevUserMsg}
                    onOpenSource={onOpenSourceInBrowser}
                  />
                </div>
              );
            })}

            {/* Live Tool Chips + Streaming Response */}
            {isGenerating && (
              <div className="max-w-[94%] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3 anim-msg-enter">
                {activeToolTraces.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                    {activeToolTraces.map((tr, i) => (
                      <span
                        key={`${tr.name}_${i}`}
                        className="inline-flex items-center gap-1.5 font-mono-tabular"
                      >
                        {tr.status === "done" ? (
                          <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" />
                        ) : (
                          <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />
                        )}
                        <span>{tr.name}</span>
                        {i < activeToolTraces.length - 1 && <span aria-hidden="true">·</span>}
                      </span>
                    ))}
                  </div>
                )}

                <div className="text-base text-[var(--text-primary)] whitespace-pre-wrap">
                  {streamingText || t("chat.searchingData")}
                  <span
                    aria-hidden="true"
                    className="inline-block w-0.5 h-5 bg-[var(--accent)] ml-1 align-middle anim-caret"
                  />
                </div>
              </div>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
};
