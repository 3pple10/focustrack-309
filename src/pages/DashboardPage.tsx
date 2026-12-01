import React, { useState } from 'react';
import {
  AlarmClock,
  Check,
  CheckCircle2,
  Circle,
  Loader2,
  Plus,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/Dialog';
import { Input, Textarea } from '../components/ui/Input';
import { cn } from '../components/ui/cn';
import { VoiceMicButton } from '../components/VoiceMicButton';
import { useTrackFlow } from '../context/TrackFlowContext';
import type { AiOrganizedTaskDraft, TaskPriority, WorkloadStatus } from '../types/trackflow';
import { getWorkloadLabel, sortPersonalTasksForDisplay } from '../utils/workload';

function statusTextColor(status: WorkloadStatus): string {
  if (status === 'free') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function statusBarColor(status: WorkloadStatus): string {
  if (status === 'free') return 'bg-emerald-500';
  if (status === 'medium') return 'bg-amber-500';
  return 'bg-red-500';
}

function priorityLabelColor(priority: TaskPriority): string {
  if (priority === 'high') return 'text-red-600 dark:text-red-400 font-semibold';
  if (priority === 'low') return 'text-slate-500 dark:text-slate-400';
  return 'text-amber-600 dark:text-amber-400 font-medium';
}

export function DashboardPage() {
  const {
    currentUser,
    selfWorkload,
    sortedPersonalTasks,
    savePersonalTaskDrafts,
    addManualPersonalTask,
    togglePersonalTaskDone,
    togglePersonalTaskStar,
    updatePersonalTaskAlarm,
    deletePersonalTask,
  } = useTrackFlow();

  // Feature 1: Smart Task Organizer state
  const [organizerInput, setOrganizerInput] = useState('');
  const [isOrganizing, setIsOrganizing] = useState(false);
  const [organizerError, setOrganizerError] = useState<string | null>(null);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<AiOrganizedTaskDraft[]>([]);
  const [isSavingDrafts, setIsSavingDrafts] = useState(false);

  // Task list filter & manual add dialog
  const [filterMode, setFilterMode] = useState<'active' | 'all'>('active');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualTime, setManualTime] = useState('');
  const [manualAlarm, setManualAlarm] = useState('');
  const [manualPriority, setManualPriority] = useState<TaskPriority>('medium');
  const [manualStarred, setManualStarred] = useState(false);

  const visibleTasks =
    filterMode === 'active'
      ? sortedPersonalTasks.filter((t) => t.status === 'active')
      : sortedPersonalTasks;

  const activeCount = sortedPersonalTasks.filter((t) => t.status === 'active').length;
  const doneCount = sortedPersonalTasks.filter((t) => t.status === 'done').length;

  const handleVoiceAppend = (spoken: string) => {
    setOrganizerInput((prev) => (prev.trim() ? `${prev.trim()}, ${spoken}` : spoken));
  };

  const handleOrganizeWithAi = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = organizerInput.trim();
    if (!trimmed) {
      setOrganizerError('Type or speak at least one task to organize.');
      return;
    }

    setIsOrganizing(true);
    setOrganizerError(null);
    try {
      const res = await fetch('/api/ai/organize-tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          currentLocalTime: new Date().toISOString(),
        }),
      });
      const data = (await res.json()) as {
        assistantMessage?: string;
        tasks?: AiOrganizedTaskDraft[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not organize tasks.');
      }
      const proposed = Array.isArray(data.tasks) ? data.tasks : [];
      if (proposed.length === 0) {
        setOrganizerError('No clear tasks were found. Try listing tasks separated by commas or lines.');
        return;
      }
      setAiMessage(data.assistantMessage ?? null);
      setDrafts(sortPersonalTasksForDisplay(proposed));
    } catch (err) {
      setOrganizerError(err instanceof Error ? err.message : 'AI organizer failed.');
    } finally {
      setIsOrganizing(false);
    }
  };

  const updateDraft = (id: string, patch: Partial<AiOrganizedTaskDraft>) => {
    setDrafts((prev) =>
      sortPersonalTasksForDisplay(prev.map((d) => (d.id === id ? { ...d, ...patch } : d))),
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleConfirmDrafts = async () => {
    if (drafts.length === 0) return;
    setIsSavingDrafts(true);
    try {
      await savePersonalTaskDrafts(drafts, 'organizer');
      toast.success(`Saved ${drafts.length} organized task${drafts.length === 1 ? '' : 's'}.`);
      setDrafts([]);
      setAiMessage(null);
      setOrganizerInput('');
    } catch {
      toast.error('Failed to save organized tasks.');
    } finally {
      setIsSavingDrafts(false);
    }
  };

  const handleDiscardDrafts = () => {
    setDrafts([]);
    setAiMessage(null);
  };

  const handleAddManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    await addManualPersonalTask({
      title: manualTitle.trim(),
      scheduledTime: manualTime || null,
      alarmTime: manualAlarm || null,
      priority: manualPriority,
      starred: manualStarred,
    });
    toast.success('Task added.');
    setManualTitle('');
    setManualTime('');
    setManualAlarm('');
    setManualPriority('medium');
    setManualStarred(false);
    setManualOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Page Intro & Workload Summary */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Welcome, {currentUser?.name?.split(' ')[0] || 'there'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Organize your day in Bangla, English, or Hindi. Preview AI plans before saving.
          </p>
        </div>

        <Button type="button" onClick={() => setManualOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Task
        </Button>
      </div>

      {/* 3 Clean Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Personal Tasks
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {activeCount}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                active ({doneCount} done)
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Project Tasks
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {selfWorkload.projectActiveCount}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                assigned across projects
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Your Workload
              </p>
              <span className={cn('text-xs font-semibold', statusTextColor(selfWorkload.workloadStatus))}>
                {getWorkloadLabel(selfWorkload.workloadStatus)}
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {selfWorkload.workloadPct}%
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                ({selfWorkload.totalActiveTasks} total active)
              </span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={cn('h-full transition-all', statusBarColor(selfWorkload.workloadStatus))}
                style={{ width: `${selfWorkload.workloadPct}%` }}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Feature 1: Smart Task Organizer */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Smart Task Organizer
          </CardTitle>
          <CardDescription>
            Type or speak multiple tasks with times. AI sorts earlier times first, highlights important same-time tasks with a Star, and lets you set Alarms before you confirm.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleOrganizeWithAi} className="space-y-3">
            <Textarea
              value={organizerInput}
              onChange={(e) => setOrganizerInput(e.target.value)}
              placeholder="Example: 2pm call client, 9am urgent client pitch (alarm 8:45am), 9am check emails, 5pm gym — or speak in বাংলা / हिन्दी"
              rows={3}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <VoiceMicButton onTranscript={handleVoiceAppend} />

              <div className="flex items-center gap-2">
                {organizerInput && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setOrganizerInput('')}
                    disabled={isOrganizing}
                  >
                    Clear
                  </Button>
                )}
                <Button type="submit" disabled={isOrganizing || !organizerInput.trim()}>
                  {isOrganizing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Organizing…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Organize Tasks
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>

          {organizerError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
            >
              {organizerError}
            </div>
          )}

          {/* Proposed Preview (Must Confirm before Saving) */}
          {drafts.length > 0 && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Arranged Preview ({drafts.length} tasks) — not saved yet
                  </p>
                  {aiMessage && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{aiMessage}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={handleDiscardDrafts}>
                    Discard
                  </Button>
                  <Button type="button" size="sm" onClick={handleConfirmDrafts} disabled={isSavingDrafts}>
                    {isSavingDrafts ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Confirm & Save
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5">
                {drafts.map((draft, idx) => (
                  <div
                    key={draft.id}
                    className="flex flex-col gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span className="mt-1 text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                        {idx + 1}.
                      </span>
                      <button
                        type="button"
                        aria-label={draft.starred ? 'Unstar task' : 'Star task'}
                        onClick={() => updateDraft(draft.id, { starred: !draft.starred })}
                        className="mt-0.5 rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        <Star
                          className={cn(
                            'h-4 w-4',
                            draft.starred
                              ? 'fill-amber-400 text-amber-500'
                              : 'text-slate-400',
                          )}
                        />
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) => updateDraft(draft.id, { title: e.target.value })}
                          className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:underline"
                          aria-label="Draft task title"
                        />
                        {draft.notes && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">{draft.notes}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0">
                      <label className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>Time</span>
                        <input
                          type="time"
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
                          aria-label="Set alarm time"
                          value={draft.alarmTime ?? ''}
                          onChange={(e) =>
                            updateDraft(draft.id, { alarmTime: e.target.value || null })
                          }
                          className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs text-slate-800 dark:text-slate-200"
                        />
                      </label>

                      <select
                        aria-label="Priority"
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

                      <button
                        type="button"
                        aria-label="Remove draft task"
                        onClick={() => removeDraft(draft.id)}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-red-600 cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Saved Personal Tasks */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <div>
            <CardTitle>Your Tasks</CardTitle>
            <CardDescription>Sorted by time, starred importance, and priority.</CardDescription>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setFilterMode('active')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors',
                filterMode === 'active'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
              )}
            >
              Active ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors',
                filterMode === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
              )}
            >
              All ({sortedPersonalTasks.length})
            </button>
          </div>
        </CardHeader>

        <CardContent>
          {visibleTasks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {filterMode === 'active' ? 'No active personal tasks yet.' : 'No personal tasks yet.'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Use the Smart Task Organizer above or click Add Task to get started.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex flex-col gap-3 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      aria-label={task.status === 'done' ? 'Mark task active' : 'Mark task done'}
                      onClick={() => void togglePersonalTaskDone(task.id)}
                      className="mt-0.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer shrink-0"
                    >
                      {task.status === 'done' ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label={task.starred ? 'Remove star' : 'Star task'}
                      onClick={() => void togglePersonalTaskStar(task.id)}
                      className="mt-0.5 rounded p-0.5 text-slate-400 hover:text-amber-500 cursor-pointer shrink-0"
                    >
                      <Star
                        className={cn(
                          'h-4 w-4',
                          task.starred ? 'fill-amber-400 text-amber-500' : 'text-slate-400',
                        )}
                      />
                    </button>

                    <div className="min-w-0 flex-1">
                      <p
                        className={cn(
                          'text-sm font-medium',
                          task.status === 'done'
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100',
                        )}
                      >
                        {task.title}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                        {task.scheduledTime && (
                          <span className="font-mono tabular-nums">{task.scheduledTime}</span>
                        )}
                        <span className={cn('capitalize', priorityLabelColor(task.priority))}>
                          {task.priority}
                        </span>
                        {task.notes && <span className="truncate max-w-md">{task.notes}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pl-12 sm:pl-0">
                    <label className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <AlarmClock
                        className={cn(
                          'h-3.5 w-3.5',
                          task.alarmTime ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400',
                        )}
                      />
                      <input
                        type="time"
                        aria-label={`Alarm for ${task.title}`}
                        value={task.alarmTime ?? ''}
                        onChange={(e) =>
                          void updatePersonalTaskAlarm(task.id, e.target.value || null)
                        }
                        className="h-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs text-slate-700 dark:text-slate-200"
                      />
                    </label>
                    {task.alarmTime && (
                      <button
                        type="button"
                        aria-label="Clear alarm"
                        onClick={() => void updatePersonalTaskAlarm(task.id, null)}
                        className="rounded p-1 text-xs text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={`Delete ${task.title}`}
                      onClick={() => void deletePersonalTask(task.id)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Manual Add Task Dialog */}
      <Dialog open={manualOpen} onOpenChange={setManualOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Personal Task</DialogTitle>
            <DialogDescription>Create a single task with optional time, star, and alarm.</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddManualSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="manual-title">
                Task title
              </label>
              <Input
                id="manual-title"
                required
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="e.g. Submit assignment report"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="manual-time">
                  Time (optional)
                </label>
                <Input
                  id="manual-time"
                  type="time"
                  value={manualTime}
                  onChange={(e) => setManualTime(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="manual-alarm">
                  Alarm (optional)
                </label>
                <Input
                  id="manual-alarm"
                  type="time"
                  value={manualAlarm}
                  onChange={(e) => setManualAlarm(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1.5 flex-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="manual-priority">
                  Priority
                </label>
                <select
                  id="manual-priority"
                  value={manualPriority}
                  onChange={(e) => setManualPriority(e.target.value as TaskPriority)}
                  className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setManualStarred((s) => !s)}
                className={cn(
                  'mt-5 inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium cursor-pointer',
                  manualStarred
                    ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300',
                )}
              >
                <Star className={cn('h-4 w-4', manualStarred && 'fill-amber-400 text-amber-500')} />
                Star
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setManualOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Task</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
