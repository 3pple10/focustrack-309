import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlarmClock,
  ArrowRight,
  Check,
  CornerDownRight,
  Loader2,
  Plus,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Textarea } from '../components/ui/Input';
import { cn } from '../components/ui/cn';
import { VoiceMicButton } from '../components/VoiceMicButton';
import { useTrackFlow } from '../context/TrackFlowContext';
import type { AiOrganizedTaskDraft, TaskDepth, TaskPriority } from '../types/trackflow';
import { getPersonalChildLevelLabel } from '../utils/personalHierarchy';

function makeDraftId(): string {
  return `qcd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function orderDraftsPreorder(drafts: AiOrganizedTaskDraft[]): Array<{
  draft: AiOrganizedTaskDraft;
  depth: TaskDepth;
}> {
  const byId = new Map(drafts.map((d) => [d.id, d]));
  const childrenByParent = new Map<string, AiOrganizedTaskDraft[]>();
  const roots: AiOrganizedTaskDraft[] = [];

  for (const d of drafts) {
    const pid = d.parentDraftId && d.parentDraftId !== d.id && byId.has(d.parentDraftId)
      ? d.parentDraftId
      : null;
    if (pid) {
      const list = childrenByParent.get(pid) ?? [];
      list.push(d);
      childrenByParent.set(pid, list);
    } else {
      roots.push(d);
    }
  }

  const ordered: Array<{ draft: AiOrganizedTaskDraft; depth: TaskDepth }> = [];
  const visited = new Set<string>();

  const walk = (node: AiOrganizedTaskDraft, depth: number) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    const clampedDepth = (depth >= 2 ? 2 : depth === 1 ? 1 : 0) as TaskDepth;
    ordered.push({ draft: node, depth: clampedDepth });
    for (const child of childrenByParent.get(node.id) ?? []) {
      walk(child, clampedDepth + 1);
    }
  };

  for (const r of roots) {
    walk(r, 0);
  }
  for (const d of drafts) {
    if (!visited.has(d.id)) walk(d, 0);
  }

  return ordered;
}

export function QuickCapturePage() {
  const { savePersonalTaskDrafts } = useTrackFlow();

  const [rawText, setRawText] = useState('');
  const [isCleaning, setIsCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cleanedSummary, setCleanedSummary] = useState<string | null>(null);
  const [assistantMessage, setAssistantMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<AiOrganizedTaskDraft[]>([]);
  const [draftSource, setDraftSource] = useState<'quick_capture' | 'manual'>('quick_capture');
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const orderedDrafts = useMemo(() => orderDraftsPreorder(drafts), [drafts]);

  const handleVoiceAppend = (spoken: string) => {
    setRawText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
  };

  const handleCleanText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Type or speak your thoughts first.');
      return;
    }

    setIsCleaning(true);
    setError(null);
    setSavedSuccess(false);
    try {
      const res = await fetch('/api/ai/quick-capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          currentLocalTime: new Date().toISOString(),
        }),
      });
      const data = (await res.json()) as {
        assistantMessage?: string;
        cleanedSummary?: string;
        tasks?: AiOrganizedTaskDraft[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not clean your note.');
      }

      const proposed = Array.isArray(data.tasks) ? data.tasks : [];
      if (proposed.length === 0) {
        setError('Could not extract clear tasks from that note. Try adding a bit more detail.');
        return;
      }

      setAssistantMessage(data.assistantMessage ?? null);
      setCleanedSummary(data.cleanedSummary ?? null);
      setDraftSource('quick_capture');
      setDrafts(proposed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick Capture AI failed.');
    } finally {
      setIsCleaning(false);
    }
  };

  const addDraftRow = (parentDraftId: string | null, depth: TaskDepth) => {
    if (depth > 2) return;
    setSavedSuccess(false);
    setError(null);
    if (drafts.length === 0) {
      setDraftSource('manual');
      setCleanedSummary(null);
      setAssistantMessage(null);
    }
    setDrafts((prev) => [
      ...prev,
      {
        id: makeDraftId(),
        title: '',
        scheduledTime: null,
        priority: 'medium',
        starred: false,
        alarmTime: null,
        notes: '',
        parentDraftId,
        depth,
      },
    ]);
  };

  const updateDraft = (id: string, patch: Partial<AiOrganizedTaskDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const removeDraftCascade = (id: string) => {
    setDrafts((prev) => {
      const toRemove = new Set<string>([id]);
      let added = true;
      while (added) {
        added = false;
        for (const item of prev) {
          if (item.parentDraftId && toRemove.has(item.parentDraftId) && !toRemove.has(item.id)) {
            toRemove.add(item.id);
            added = true;
          }
        }
      }
      return prev.filter((d) => !toRemove.has(d.id));
    });
  };

  const handleConfirmSave = async () => {
    if (drafts.length === 0) return;
    if (drafts.some((d) => !d.title.trim())) {
      toast.error('Please enter a title for every task row or remove blank rows.');
      return;
    }

    setIsSaving(true);
    try {
      await savePersonalTaskDrafts(drafts, draftSource);
      toast.success(
        `Saved ${drafts.length} task${drafts.length === 1 ? '' : 's'} to your Dashboard.`,
      );
      setDrafts([]);
      setCleanedSummary(null);
      setAssistantMessage(null);
      setRawText('');
      setSavedSuccess(true);
    } catch {
      toast.error('Failed to save tasks.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscard = () => {
    setDrafts([]);
    setCleanedSummary(null);
    setAssistantMessage(null);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Quick Capture
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Dump thoughts by typing or voice in English, Bangla, or Hindi — or build Tasks → Subtasks → Sub-subtasks manually before saving.
          </p>
        </div>

        <Button type="button" variant="outline" onClick={() => addDraftRow(null, 0)}>
          <Plus className="h-4 w-4" />
          Add Task Manually
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Brain Dump</CardTitle>
          <CardDescription>
            Write or speak freely — AI cleans &amp; structures tasks, subtasks, and sub-subtasks automatically, or you can add them manually below.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleCleanText} className="space-y-4">
            <Textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="e.g. uhh need to pay electricity bill before 5pm, also prepare seminar deck with subtask outline and sub-subtask intro slides tomorrow morning..."
              className="min-h-[170px] text-base leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <VoiceMicButton onTranscript={handleVoiceAppend} />

              <div className="flex flex-wrap items-center gap-2">
                {rawText && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setRawText('')}
                    disabled={isCleaning}
                  >
                    Clear
                  </Button>
                )}
                <Button type="submit" disabled={isCleaning || !rawText.trim()}>
                  {isCleaning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Cleaning…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Clean &amp; Preview Tasks
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {savedSuccess && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
              <span>Tasks saved to your Dashboard.</span>
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300 hover:underline"
              >
                View Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      {orderedDrafts.length > 0 && (
        <Card className="border-indigo-200 dark:border-indigo-900/70">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Task Drafts ({orderedDrafts.length}) — Review Before Saving</CardTitle>
              <CardDescription>
                {assistantMessage ||
                  'Edit anything, add Subtasks (Level 1) or Sub-subtasks (Level 2), then Confirm & Save.'}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => addDraftRow(null, 0)}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Task
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleDiscard}>
                Discard
              </Button>
              <Button type="button" size="sm" onClick={handleConfirmSave} disabled={isSaving}>
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Confirm &amp; Save
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {cleanedSummary && (
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-sm text-slate-700 dark:text-slate-300">
                <span className="font-medium text-slate-900 dark:text-slate-100">Cleaned summary: </span>
                {cleanedSummary}
              </div>
            )}

            <div className="space-y-2.5">
              {orderedDrafts.map(({ draft, depth }, index) => {
                const childBtnLabel = getPersonalChildLevelLabel(depth);
                return (
                  <div
                    key={draft.id}
                    data-capture-depth={depth}
                    className={cn(
                      'flex flex-col gap-2.5 rounded-xl border transition-colors',
                      depth === 0 &&
                        'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5',
                      depth === 0 && index > 0 && 'mt-3.5',
                      depth === 1 &&
                        'ml-4 sm:ml-8 border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/75 dark:bg-indigo-950/35 p-3 sm:px-3.5',
                      depth === 2 &&
                        'ml-8 sm:ml-14 border-teal-200/80 dark:border-teal-900/60 bg-teal-50/80 dark:bg-teal-950/30 p-2.5 sm:px-3.5',
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        aria-label={draft.starred ? 'Unstar task' : 'Star task'}
                        onClick={() => updateDraft(draft.id, { starred: !draft.starred })}
                        className="mt-0.5 rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        <Star
                          className={cn(
                            'h-4 w-4',
                            draft.starred ? 'fill-amber-400 text-amber-500' : 'text-slate-400',
                          )}
                        />
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        {depth > 0 && (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[11px] font-semibold',
                              depth === 1
                                ? 'text-indigo-700 dark:text-indigo-300'
                                : 'text-teal-700 dark:text-teal-300',
                            )}
                          >
                            <CornerDownRight className="h-3 w-3" />
                            {depth === 1 ? 'Subtask' : 'Sub-subtask'}
                          </span>
                        )}
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) => updateDraft(draft.id, { title: e.target.value })}
                          placeholder={
                            depth === 0
                              ? 'Main task title…'
                              : depth === 1
                              ? 'Subtask title…'
                              : 'Sub-subtask title…'
                          }
                          className="w-full rounded bg-transparent px-1.5 py-0.5 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:bg-white/80 dark:focus:bg-slate-950/60 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                          aria-label={
                            depth === 0
                              ? 'Draft task title'
                              : depth === 1
                              ? 'Draft subtask title'
                              : 'Draft sub-subtask title'
                          }
                        />
                        {draft.notes && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 px-1.5">{draft.notes}</p>
                        )}
                      </div>

                      <button
                        type="button"
                        aria-label="Remove draft task"
                        onClick={() => removeDraftCascade(draft.id)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-red-600 cursor-pointer shrink-0"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pl-8">
                      <div>
                        {childBtnLabel && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => addDraftRow(draft.id, (depth + 1) as TaskDepth)}
                            className="h-7 px-2 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/50"
                          >
                            <Plus className="h-3 w-3" />
                            {childBtnLabel}
                          </Button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>Time</span>
                          <input
                            type="time"
                            aria-label={`Time for ${draft.title || 'task'}`}
                            value={draft.scheduledTime ?? ''}
                            onChange={(e) =>
                              updateDraft(draft.id, { scheduledTime: e.target.value || null })
                            }
                            className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs text-slate-800 dark:text-slate-200"
                          />
                        </label>

                        <label className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                          <AlarmClock className="h-3.5 w-3.5" />
                          <input
                            type="time"
                            aria-label={`Alarm time for ${draft.title || 'task'}`}
                            value={draft.alarmTime ?? ''}
                            onChange={(e) =>
                              updateDraft(draft.id, { alarmTime: e.target.value || null })
                            }
                            className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs text-slate-800 dark:text-slate-200"
                          />
                        </label>

                        <select
                          aria-label="Task priority"
                          value={draft.priority}
                          onChange={(e) =>
                            updateDraft(draft.id, { priority: e.target.value as TaskPriority })
                          }
                          className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                        >
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
