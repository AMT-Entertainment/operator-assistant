import React, { useEffect, useState } from "react";
import {
  Folder,
  FileText,
  Search,
  RefreshCw,
  MessageSquare,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { apiFetch } from "../../core/api";
import type { FileTreeNode } from "../../core/types";
import { useApp } from "../state/store";

export const DataBrowser: React.FC<{ initialFile?: string | null }> = ({ initialFile }) => {
  const {
    t,
    indexStatus,
    reindexData,
    activeMachine,
    setComposerText,
    setActivePage,
  } = useApp();

  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({
    machines: true,
    "machines/TBA": true,
    "machines/TUB": true,
    materials: true,
    shared: true,
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<
    Array<{ relativePath: string; machine: string; content: string }>
  >([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(initialFile ?? null);
  const [fileContent, setFileContent] = useState<string>("");
  const [loadingFile, setLoadingFile] = useState(false);

  const loadTree = () => {
    apiFetch("/api/cmd/data/tree")
      .then((r) => r.json())
      .then((d) => setTree(d.tree ?? []))
      .catch(() => {});
  };

  useEffect(() => {
    loadTree();
  }, [indexStatus.lastIndexedAt]);

  const openFile = async (relPath: string) => {
    setSelectedPath(relPath);
    setLoadingFile(true);
    try {
      const res = await apiFetch("/api/cmd/data/read-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: relPath }),
      });
      const data = await res.json();
      setFileContent(data.content ?? data.error ?? "");
    } finally {
      setLoadingFile(false);
    }
  };

  useEffect(() => {
    if (initialFile) {
      void openFile(initialFile);
    }
  }, [initialFile]);

  const handleSearch = async (q: string) => {
    setSearchQuery(q);
    if (q.trim().length < 2) {
      setSearchHits([]);
      return;
    }
    const res = await apiFetch("/api/cmd/data/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q, machine: activeMachine }),
    });
    const data = await res.json();
    setSearchHits(data.hits ?? []);
  };

  const toggleDir = (rel: string) => {
    setExpandedDirs((prev) => ({ ...prev, [rel]: !prev[rel] }));
  };

  const renderTreeNodes = (nodes: FileTreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      if (node.kind === "dir") {
        const open = Boolean(expandedDirs[node.relativePath]);
        return (
          <div key={node.relativePath}>
            <button
              type="button"
              onClick={() => toggleDir(node.relativePath)}
              style={{ paddingLeft: `${depth * 14 + 10}px` }}
              className="w-full min-h-[44px] flex items-center gap-2 rounded-lg pr-3 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              {open ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              )}
              <Folder className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{node.name}</span>
            </button>
            {open && node.children && <div>{renderTreeNodes(node.children, depth + 1)}</div>}
          </div>
        );
      }

      const active = selectedPath === node.relativePath;
      return (
        <button
          key={node.relativePath}
          type="button"
          onClick={() => void openFile(node.relativePath)}
          style={{ paddingLeft: `${depth * 14 + 28}px` }}
          className={`w-full min-h-[44px] flex items-center justify-between gap-2 rounded-lg pr-3 text-left text-sm cursor-pointer ${
            active
              ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 shrink-0" />
            <span className="truncate">{node.name}</span>
          </span>
          <span className="text-xs text-[var(--text-muted)] font-mono-tabular shrink-0">
            {node.ext}
          </span>
        </button>
      );
    });
  };

  return (
    <div className="h-full flex flex-col gap-4 p-5 pb-20 overflow-hidden">
      {/* Header & Search */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            {t("dataBrowser.title")}
          </h1>
          <p className="text-sm text-[var(--text-muted)] font-mono-tabular">
            {indexStatus.dataFolderPath} · {indexStatus.fileCount} {t("dataBrowser.files")} ·{" "}
            {indexStatus.chunkCount} {t("dataBrowser.chunks")}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void reindexData()}
          disabled={indexStatus.indexing}
          className="min-h-[48px] inline-flex items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
        >
          <RefreshCw
            className={`h-4 w-4 ${indexStatus.indexing ? "anim-thinking-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{t("dataBrowser.reindex")}</span>
        </button>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search
          className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-[var(--text-muted)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => void handleSearch(e.target.value)}
          placeholder={t("dataBrowser.searchPlaceholder")}
          aria-label={t("dataBrowser.searchPlaceholder")}
          className="w-full min-h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-11 pr-4 text-base text-[var(--text-primary)]"
        />
      </div>

      {/* Two-pane Tree/Hits + Preview */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 overflow-y-auto">
          {searchQuery.trim().length >= 2 ? (
            <div className="space-y-2">
              {searchHits.length === 0 ? (
                <p className="p-3 text-sm text-[var(--text-muted)]">{t("dataBrowser.noHits")}</p>
              ) : (
                searchHits.map((hit, idx) => (
                  <button
                    key={`${hit.relativePath}_${idx}`}
                    type="button"
                    onClick={() => void openFile(hit.relativePath)}
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 text-left hover:border-[var(--accent)] cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs font-mono-tabular text-[var(--accent)]">
                      <span className="truncate">{hit.relativePath}</span>
                      <span>{hit.machine}</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-3">
                      {hit.content}
                    </p>
                  </button>
                ))
              )}
            </div>
          ) : (
            <div>{renderTreeNodes(tree)}</div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex flex-col min-h-0">
          {selectedPath ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3 mb-3">
                <span className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)] truncate">
                  {selectedPath}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setComposerText(`Explain key limits and values from ${selectedPath}`);
                    setActivePage("chat");
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--accent-fg)] cursor-pointer shrink-0"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  <span>{t("dataBrowser.askAboutFile")}</span>
                </button>
              </div>
              {loadingFile ? (
                <div className="space-y-2.5 p-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-4 rounded bg-[var(--bg-elevated)] overflow-hidden relative"
                    >
                      <div className="h-full w-1/2 bg-white/10 anim-topbar-shimmer" />
                    </div>
                  ))}
                </div>
              ) : (
                <pre className="flex-1 overflow-auto font-mono-tabular text-xs sm:text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                  {fileContent}
                </pre>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center p-6 text-sm text-[var(--text-muted)]">
              {t("dataBrowser.previewEmpty")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
