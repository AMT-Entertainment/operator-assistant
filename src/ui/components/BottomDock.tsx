import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  Square,
  Camera,
  X,
  ShieldAlert,
  Sparkles,
  KeyRound,
  MessageSquare,
  ChevronUp,
  ChevronDown,
  Mic,
} from "lucide-react";
import { useApp } from "../state/store";
import { TalkButton } from "./TalkButton";

export const BottomDock: React.FC = () => {
  const {
    t,
    settings,
    activePage,
    modelMode,
    setModelMode,
    composerText,
    setComposerText,
    attachedImage,
    setAttachedImage,
    isGenerating,
    sendMessage,
    cancelGeneration,
    interimTranscript,
    talkState,
    canSendChat,
    keyConfigured,
    keyStatus,
    setActivePage,
    testNimConnection,
  } = useApp();

  const [expanded, setExpanded] = useState<boolean>(activePage === "chat");
  const [closing, setClosing] = useState(false);
  const [checkingConn, setCheckingConn] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setExpanded(activePage === "chat");
  }, [activePage]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const handleExpand = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setExpanded(true);
  };

  const handleCollapse = () => {
    if (!expanded || closing) return;
    const instant =
      settings.appearance.motionMode === "off" ||
      settings.appearance.motionMode === "reduced" ||
      (typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (instant) {
      setClosing(false);
      setExpanded(false);
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setClosing(false);
      setExpanded(false);
      closeTimerRef.current = null;
    }, 190);
  };

  const gloveH = settings.appearance.gloveMode ? "min-h-[72px]" : "min-h-[52px]";
  const showAttach = modelMode === "vision" && !settings.privacy.disableImageUpload;

  const sendBlockedByKey = !canSendChat;
  const sendDisabled = sendBlockedByKey || (!composerText.trim() && !attachedImage);
  const sendDisabledHint = !keyConfigured
    ? t("chat.sendBlockedNoKey")
    : keyStatus === "checking"
      ? t("chat.sendBlockedCheckingKey")
      : t("chat.sendBlockedInvalidKey");

  const handleImageFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setAttachedImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isGenerating && !sendDisabled) void sendMessage();
    }
  };

  if (!expanded && !closing) {
    const voiceActive = talkState === "listening" || talkState === "speaking" || talkState === "thinking";
    return (
      <button
        type="button"
        data-testid="dock-expand-launcher"
        onClick={handleExpand}
        aria-label={t("chat.expandDock")}
        title={t("chat.expandDock")}
        className="anim-dock-launcher fixed bottom-4 right-4 z-30 min-h-[52px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 shadow-xl hover:border-[var(--accent)] active:scale-[0.97] transition-[border-color,transform] duration-[160ms] flex items-center gap-2.5 cursor-pointer"
      >
        <span className="h-9 w-9 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
          {voiceActive ? (
            <Mic className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
        <span className="font-display text-sm font-bold text-[var(--text-primary)] whitespace-nowrap">
          {t("chat.expandDock")}
        </span>
        <ChevronUp className="h-4 w-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
      </button>
    );
  }

  return (
    <footer
      data-testid="chat-bottom-dock"
      className={`shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 pt-2 pb-3 z-30 ${
        closing ? "anim-dock-collapse" : "anim-dock-expand"
      }`}
    >
      {/* Live interim transcript + word-by-word fade */}
      {talkState === "listening" && interimTranscript && (
        <div
          aria-live="polite"
          className="mx-auto max-w-4xl mb-2 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-2 text-base font-medium text-[var(--text-primary)]"
        >
          {interimTranscript}
        </div>
      )}

      {/* Missing or invalid API key notice */}
      {sendBlockedByKey && (
        <div
          role="status"
          data-testid="api-key-send-notice"
          className="mx-auto max-w-6xl mb-2 rounded-xl border border-[var(--status-warn)] bg-amber-500/10 px-3.5 py-2 flex items-center justify-between gap-3 text-xs font-medium text-[var(--status-warn)]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{sendDisabledHint}</span>
          </div>
          <button
            type="button"
            disabled={checkingConn}
            onClick={async () => {
              setCheckingConn(true);
              try {
                const res = await testNimConnection();
                if (!res.ok) {
                  setActivePage("settings");
                }
              } finally {
                setCheckingConn(false);
              }
            }}
            className="shrink-0 underline underline-offset-2 font-semibold hover:opacity-80 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {checkingConn ? t("chat.sendBlockedCheckingKey") : t("chat.openNetworkSettings")}
          </button>
        </div>
      )}

      {/* Image preview + auto-suggest switching to Vision */}
      {attachedImage && (
        <div className="mx-auto max-w-4xl mb-2 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2">
          <div className="flex items-center gap-3">
            <img
              src={attachedImage}
              alt="Attached shop-floor photo"
              className="h-14 w-14 rounded-lg object-cover border border-[var(--border-hairline)]"
            />
            {modelMode !== "vision" && (
              <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                <span>{t("models.suggestVision")}</span>
                <button
                  type="button"
                  onClick={() => setModelMode("vision")}
                  className="ml-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--accent-fg)] cursor-pointer whitespace-nowrap"
                >
                  {t("models.switchToVision")}
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label={t("chat.removeImage")}
            onClick={() => setAttachedImage(null)}
            className="h-10 w-10 rounded-lg border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Dock Row: Input left + HUGE Talk Button + Collapse Arrow right */}
      <div className="mx-auto max-w-6xl flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="w-full md:flex-1 flex items-center gap-2 sm:gap-3 min-w-0">
          <label className="sr-only" htmlFor="operator-chat-input">
            {t("chat.inputPlaceholder")}
          </label>
          <input
            id="operator-chat-input"
            type="text"
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("chat.inputPlaceholder")}
            className={`flex-1 min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 sm:px-4 text-sm sm:text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] ${gloveH}`}
          />

          {/* Vision attach/camera button slides in cleanly when Vision mode is active */}
          <div
            className={`overflow-hidden transition-all duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] shrink-0 ${
              showAttach ? "w-auto opacity-100 translate-x-0" : "w-0 opacity-0 translate-x-4 pointer-events-none"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleImageFile(e.target.files?.[0])}
            />
            <button
              type="button"
              aria-label={t("chat.attachImage")}
              onClick={() => fileInputRef.current?.click()}
              className={`px-3 sm:px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)] flex items-center gap-2 whitespace-nowrap cursor-pointer ${gloveH}`}
            >
              <Camera className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline text-sm font-semibold">{t("chat.attachImage")}</span>
            </button>
          </div>

          {isGenerating ? (
            <button
              type="button"
              onClick={cancelGeneration}
              aria-label={t("chat.stop")}
              className={`px-3.5 sm:px-5 rounded-xl bg-[var(--status-critical)] text-white font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${gloveH}`}
            >
              <Square className="h-5 w-5 fill-current shrink-0" aria-hidden="true" />
              <span>{t("chat.stop")}</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="chat-send-button"
              onClick={() => void sendMessage()}
              disabled={sendDisabled}
              aria-disabled={sendDisabled}
              title={sendBlockedByKey ? sendDisabledHint : t("chat.send")}
              aria-label={t("chat.send")}
              className={`px-3.5 sm:px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-opacity duration-[160ms] ${gloveH}`}
            >
              <Send className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{t("chat.send")}</span>
            </button>
          )}
        </div>

        {/* Talk Button + Collapse Arrow */}
        <div className="flex items-center gap-2.5 shrink-0">
          <TalkButton />
          <button
            type="button"
            data-testid="dock-collapse-button"
            onClick={handleCollapse}
            aria-label={t("chat.collapseDock")}
            title={t("chat.collapseDock")}
            className="h-11 w-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] active:scale-95 transition-[border-color,color,transform] duration-[160ms] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronDown className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Permanent safety reminder */}
      <div className="mt-1 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
        <ShieldAlert className="h-3.5 w-3.5 text-[var(--status-warn)] shrink-0" aria-hidden="true" />
        <span>{t("safetyHint")}</span>
      </div>
    </footer>
  );
};
