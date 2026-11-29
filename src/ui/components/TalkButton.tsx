import React from "react";
import { Mic, Square, AlertTriangle } from "lucide-react";
import { useApp } from "../state/store";

export const TalkButton: React.FC = () => {
  const {
    t,
    settings,
    talkState,
    talkErrorReason,
    micLevel,
    handleTalkButtonPress,
    handleTalkButtonRelease,
  } = useApp();

  const configuredSize = Math.min(280, Math.max(140, settings.appearance.talkButtonSizePx || 180));
  const [viewportH, setViewportH] = React.useState(
    typeof window !== "undefined" ? window.innerHeight : 900
  );
  React.useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const sizePx = viewportH < 720 ? Math.min(configuredSize, 136) : configuredSize;
  const isHoldMode = settings.voice.interactionMode === "hold";

  const stateLabel =
    talkState === "listening"
      ? t("talk.listening")
      : talkState === "thinking"
        ? t("talk.thinking")
        : talkState === "speaking"
          ? t("talk.speaking")
          : talkState === "error"
            ? talkErrorReason || t("talk.errorNoMic")
            : isHoldMode
              ? t("talk.holdIdle")
              : t("talk.idle");

  const ringLevels = [
    1 + micLevel * 0.25,
    1 + micLevel * 0.38,
    1 + micLevel * 0.5,
  ];

  const bgClass =
    talkState === "listening"
      ? "bg-[var(--bg-elevated)] text-[var(--accent)] border-[var(--accent)]"
      : talkState === "speaking"
        ? "bg-[#16A34A] text-white border-[#86EFAC]"
        : talkState === "thinking"
          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-hairline)]"
          : talkState === "error"
            ? "bg-[#D97706] text-[#0B0F14] border-[#FDE68A]"
            : "bg-[var(--accent)] text-[var(--accent-fg)] border-transparent";

  return (
    <div className="flex flex-col items-center justify-center shrink-0">
      {/* +24px generous clearance hit area around the talk button */}
      <div
        className="relative flex items-center justify-center p-4"
        style={{
          minWidth: sizePx + 40,
          minHeight: sizePx + 32,
        }}
      >
        {/* IDLE subtle breathing soft outer ring */}
        {talkState === "idle" && (
          <div
            aria-hidden="true"
            className="absolute rounded-full border-2 border-[var(--accent)] anim-idle-breathe pointer-events-none"
            style={{ width: sizePx + 18, height: sizePx + 18 }}
          />
        )}

        {/* LISTENING 3 concentric rings driven by live microphone level */}
        {talkState === "listening" &&
          ringLevels.map((scale, idx) => (
            <div
              key={idx}
              aria-hidden="true"
              className="absolute rounded-full border-2 border-[var(--accent)] pointer-events-none transition-transform duration-[90ms]"
              style={{
                width: sizePx,
                height: sizePx,
                transform: `scale(${scale.toFixed(3)})`,
                opacity: Math.max(0.08, 0.55 - idx * 0.16 - micLevel * 0.15),
              }}
            />
          ))}

        {/* THINKING 2px rotating arc */}
        {talkState === "thinking" && (
          <div
            aria-hidden="true"
            className="absolute rounded-full border-2 border-transparent border-t-[var(--accent)] border-r-[var(--accent)] anim-thinking-spin pointer-events-none"
            style={{ width: sizePx + 10, height: sizePx + 10 }}
          />
        )}

        {/* Main Glove-First Button */}
        <button
          type="button"
          data-testid="big-talk-button"
          aria-label={stateLabel}
          onClick={!isHoldMode ? handleTalkButtonPress : undefined}
          onPointerDown={isHoldMode ? handleTalkButtonPress : undefined}
          onPointerUp={isHoldMode ? handleTalkButtonRelease : undefined}
          onPointerCancel={isHoldMode ? handleTalkButtonRelease : undefined}
          style={{ width: sizePx, height: sizePx }}
          className={`relative rounded-full border-2 flex flex-col items-center justify-center gap-2 px-4 shadow-lg select-none cursor-pointer transition-[transform,background-color,color] duration-[160ms] active:scale-[0.96] ${bgClass}`}
        >
          {talkState === "idle" && <Mic className="h-11 w-11 shrink-0" aria-hidden="true" />}
          {talkState === "listening" && <Square className="h-10 w-10 shrink-0 fill-current" aria-hidden="true" />}
          {talkState === "error" && <AlertTriangle className="h-10 w-10 shrink-0" aria-hidden="true" />}
          {talkState === "thinking" && (
            <div className="h-9 w-9 rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent)] anim-thinking-spin" aria-hidden="true" />
          )}
          {talkState === "speaking" && (
            <div className="flex items-center gap-1.5 h-10" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((bar) => (
                <span
                  key={bar}
                  className="w-1.5 h-8 rounded-full bg-current anim-speaking-bar"
                  style={{ animationDelay: `${bar * 110}ms` }}
                />
              ))}
            </div>
          )}

          <span className="text-sm font-bold leading-tight text-center max-w-[85%]">
            {stateLabel}
          </span>
        </button>
      </div>
    </div>
  );
};
