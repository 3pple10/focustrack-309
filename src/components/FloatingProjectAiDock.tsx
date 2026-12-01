import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  Send,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Button } from './ui/Button';
import { cn } from './ui/cn';
import { VoiceMicButton } from './VoiceMicButton';
import type {
  AiProjectTaskDraft,
  ProjectAiConversationSummary,
  WorkloadStatus,
} from '../types/trackflow';
import { getWorkloadLabel, type AssigneeCandidate } from '../utils/workload';

export interface ProjectAiChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface FloatingProjectAiDockProps {
  projectName: string;
  aiInput: string;
  onAiInputChange: (value: string) => void;
  aiLoading: boolean;
  aiError: string | null;
  aiHistory: ProjectAiChatTurn[];
  conversationSummary?: ProjectAiConversationSummary | null;
  proposedDrafts: AiProjectTaskDraft[];
  isConfirmingDrafts: boolean;
  candidates: AssigneeCandidate[];
  onSubmitPrompt: (promptOverride?: string) => Promise<void> | void;
  onConfirmDrafts: () => Promise<void> | void;
  onDiscardDrafts: () => void;
  onUpdateDraftAssignee: (draftId: string, newMemberId: string) => void;
  onRemoveDraft: (draftId: string) => void;
  onClearHistory: () => void;
}

function workloadTextColor(status: WorkloadStatus): string {
  if (status === 'free') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

export function FloatingProjectAiDock({
  projectName,
  aiInput,
  onAiInputChange,
  aiLoading,
  aiError,
  aiHistory,
  conversationSummary,
  proposedDrafts,
  isConfirmingDrafts,
  candidates,
  onSubmitPrompt,
  onConfirmDrafts,
  onDiscardDrafts,
  onUpdateDraftAssignee,
  onRemoveDraft,
  onClearHistory,
}: FloatingProjectAiDockProps) {
  const hasTrayContent = aiHistory.length > 0 || Boolean(aiError) || proposedDrafts.length > 0;
  const [trayExpanded, setTrayExpanded] = useState(false);

  // Auto-open the anchored tray whenever new AI messages, errors, or proposals appear
  useEffect(() => {
    if (aiHistory.length > 0 || aiError || proposedDrafts.length > 0) {
      setTrayExpanded(true);
    }
  }, [aiHistory.length, aiError, proposedDrafts.length]);

  const draftRollups = useMemo(() => {
    const childrenByParentKey = new Map<string, AiProjectTaskDraft[]>();
    for (const d of proposedDrafts) {
      const pk = d.parentTitle?.trim().toLowerCase();
      if (pk) {
        const list = childrenByParentKey.get(pk) ?? [];
        list.push(d);
        childrenByParentKey.set(pk, list);
      }
    }

    const dueCache = new Map<string, string | null>();
    const performerCache = new Map<string, string[]>();

    const computeForDraft = (draft: AiProjectTaskDraft, trail = new Set<string>()): void => {
      const key = draft.title.trim().toLowerCase();
      if (dueCache.has(key) || trail.has(key)) return;
      trail.add(key);

      const children = childrenByParentKey.get(key) ?? [];
      if (children.length === 0) {
        dueCache.set(key, draft.dueDate ?? null);
        performerCache.set(key, draft.assigneeName ? [draft.assigneeName] : []);
        return;
      }

      const dates: string[] = [];
      const seenNames = new Set<string>();
      const names: string[] = [];
      for (const child of children) {
        computeForDraft(child, trail);
        const childKey = child.title.trim().toLowerCase();
        const childDue = dueCache.get(childKey);
        if (childDue) dates.push(childDue);
        for (const n of performerCache.get(childKey) ?? []) {
          const nk = n.toLowerCase();
          if (!seenNames.has(nk)) {
            seenNames.add(nk);
            names.push(n);
          }
        }
      }
      dates.sort();
      dueCache.set(key, dates.length > 0 ? dates[dates.length - 1] : null);
      performerCache.set(key, names);
    };

    for (const d of proposedDrafts) {
      computeForDraft(d);
    }

    return { childrenByParentKey, dueCache, performerCache };
  }, [proposedDrafts]);

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!aiLoading && aiInput.trim()) {
        void onSubmitPrompt();
      }
    }
  };

  return (
    <div
      data-testid="floating-project-ai-dock"
      className="fixed bottom-3 sm:bottom-5 left-0 right-0 lg:left-60 z-40 px-3 sm:px-6 pointer-events-none"
    >
      <div className="pointer-events-auto mx-auto w-full max-w-3xl space-y-2">
        {/* Anchored AI Conversation & Draft Proposal Tray (floats cleanly above the composer) */}
        {hasTrayContent && trayExpanded && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-[0_14px_40px_-10px_rgba(15,23,42,0.22)] dark:shadow-[0_14px_40px_-10px_rgba(0,0,0,0.65)] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Project AI Assistant · {projectName}
                </span>
                {proposedDrafts.length > 0 && (
                  <span className="text-xs text-indigo-600 dark:text-indigo-400 tabular-nums whitespace-nowrap">
                    · {proposedDrafts.length} proposed
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {(aiHistory.length > 0 || Boolean(conversationSummary?.turnCount)) && (
                  <button
                    type="button"
                    onClick={onClearHistory}
                    className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Minimize AI assistant tray"
                  onClick={() => setTrayExpanded(false)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Minimize</span>
                </button>
              </div>
            </div>

            <div className="max-h-[42vh] overflow-y-auto p-3.5 sm:p-4 space-y-3">
              {aiHistory.length > 0 && (
                <div className="space-y-2">
                  {aiHistory.map((turn) => (
                    <div
                      key={turn.id}
                      className={cn(
                        'rounded-xl px-3.5 py-2 text-sm max-w-[88%]',
                        turn.role === 'user'
                          ? 'ml-auto bg-indigo-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-200',
                      )}
                    >
                      {turn.text}
                    </div>
                  ))}
                </div>
              )}

              {aiError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
                >
                  {aiError}
                </div>
              )}

              {proposedDrafts.length > 0 && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Proposed Assignments ({proposedDrafts.length}) — review before saving
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onDiscardDrafts}
                      >
                        Discard
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void onConfirmDrafts()}
                        disabled={isConfirmingDrafts}
                      >
                        {isConfirmingDrafts ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        Confirm & Add Tasks
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {proposedDrafts.map((draft) => {
                      const titleKey = draft.title.trim().toLowerCase();
                      const isParentDraft = (draftRollups.childrenByParentKey.get(titleKey)?.length ?? 0) > 0;
                      const effectiveDue = isParentDraft
                        ? draftRollups.dueCache.get(titleKey) ?? null
                        : draft.dueDate ?? null;
                      const inheritedPerformers = isParentDraft
                        ? draftRollups.performerCache.get(titleKey) ?? []
                        : [];

                      return (
                        <div
                          key={draft.id}
                          className={cn(
                            'flex flex-col gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:flex-row sm:items-center sm:justify-between',
                            draft.depth === 1 && 'ml-4',
                            draft.depth === 2 && 'ml-8',
                          )}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            {draft.parentTitle && (
                              <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                {draft.depth === 2 ? 'Sub-subtask' : 'Subtask'} of {draft.parentTitle}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {draft.title}
                              </span>
                              {draft.roleTag && (
                                <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                                  {draft.roleTag}
                                </span>
                              )}
                            </div>
                            {draft.description && (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {draft.description}
                              </p>
                            )}
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {draft.reason}
                            </p>
                            {(effectiveDue || (draft.dependsOnTitles && draft.dependsOnTitles.length > 0)) && (
                              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {effectiveDue && (
                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                    <Calendar className="h-3 w-3" />
                                    Due {effectiveDue}
                                    {isParentDraft ? ' (from subtasks)' : ''}
                                  </span>
                                )}
                                {draft.dependsOnTitles && draft.dependsOnTitles.length > 0 && (
                                  <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                    <Lock className="h-3 w-3" />
                                    After: {draft.dependsOnTitles.join(', ')}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isParentDraft ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                                <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                <span>
                                  {inheritedPerformers.length > 0
                                    ? `Performers: ${inheritedPerformers.join(', ')}`
                                    : 'Performers: From subtasks'}
                                </span>
                              </span>
                            ) : (
                              <>
                                <select
                                  aria-label={`Assign ${draft.title}`}
                                  value={draft.assigneeMemberId ?? ''}
                                  onChange={(e) => onUpdateDraftAssignee(draft.id, e.target.value)}
                                  className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs text-slate-800 dark:text-slate-200"
                                >
                                  <option value="">Unassigned</option>
                                  {candidates.map((c) => (
                                    <option key={c.memberId} value={c.memberId}>
                                      {c.name} ({c.workloadPct}% {getWorkloadLabel(c.workloadStatus)})
                                    </option>
                                  ))}
                                </select>
                                <span
                                  className={cn(
                                    'text-xs font-semibold tabular-nums',
                                    workloadTextColor(draft.assigneeWorkloadStatus),
                                  )}
                                >
                                  {draft.assigneeWorkloadPct}%
                                </span>
                              </>
                            )}
                            <button
                              type="button"
                              aria-label="Remove proposed task"
                              onClick={() => onRemoveDraft(draft.id)}
                              className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Collapsed AI Tray Restore Strip */}
        {hasTrayContent && !trayExpanded && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setTrayExpanded(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-md backdrop-blur-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>
                {proposedDrafts.length > 0
                  ? `${proposedDrafts.length} proposed tasks ready for review`
                  : `AI conversation (${aiHistory.length})`}
              </span>
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            </button>
          </div>
        )}

        {/* Floating Bottom-Centered Agentic Prompt Dock */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSubmitPrompt();
          }}
          className="rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-[0_14px_38px_-10px_rgba(15,23,42,0.2)] dark:shadow-[0_14px_38px_-10px_rgba(0,0,0,0.65)] p-2.5 sm:p-3.5"
        >
          <div className="flex flex-col gap-2">
            <label htmlFor="floating-project-ai-input" className="sr-only">
              Ask Project AI Assistant
            </label>
            <textarea
              id="floating-project-ai-input"
              rows={2}
              value={aiInput}
              onChange={(e) => onAiInputChange(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Ask Project AI to break down tasks, subtasks & GTD assignments (Bangla, English, Hindi)…"
              className="w-full resize-none bg-transparent px-1.5 py-0.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none min-h-[36px] sm:min-h-[54px] max-h-32 leading-relaxed"
            />

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex items-center gap-2 min-w-0">
                <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 whitespace-nowrap shrink-0">
                  <Sparkles className="h-3.5 w-3.5" />
                  Project AI
                </span>
                {conversationSummary && conversationSummary.turnCount > 0 && (
                  <span
                    className="hidden md:inline-block truncate text-[11px] text-slate-400 dark:text-slate-500 max-w-[180px]"
                    title={`Memory (${conversationSummary.turnCount} turns): ${conversationSummary.recentTopic}`}
                  >
                    · {conversationSummary.turnCount} turn{conversationSummary.turnCount === 1 ? '' : 's'} remembered
                  </span>
                )}
                <VoiceMicButton
                  compact
                  onTranscript={(spoken) =>
                    onAiInputChange(aiInput.trim() ? `${aiInput.trim()} ${spoken}` : spoken)
                  }
                />
                {aiHistory.length === 0 && !aiInput.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      onAiInputChange(
                        'I want to make an e-commerce website. I need UX Designer, Coder and Manager',
                      )
                    }
                    className="hidden md:inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer truncate max-w-[260px]"
                  >
                    Try: E-commerce breakdown
                  </button>
                )}
              </div>

              <Button
                type="submit"
                size="sm"
                disabled={aiLoading || !aiInput.trim()}
                className="rounded-xl px-4 whitespace-nowrap shrink-0"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Thinking…</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    <span>Ask AI</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
