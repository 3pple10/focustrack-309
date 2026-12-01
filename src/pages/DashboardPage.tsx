import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlarmClock,
  ArrowRight,
  CheckCircle2,
  Circle,
  CornerDownRight,
  Lock,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { cn } from '../components/ui/cn';
import { useTrackFlow } from '../context/TrackFlowContext';
import type {
  InitialPersonalTaskDraft,
  PersonalTask,
  TaskDepth,
  TaskPriority,
  WorkloadStatus,
} from '../types/trackflow';
import { formatCompletionPctLabel } from '../utils/gtd';
import { getPersonalChildLevelLabel } from '../utils/personalHierarchy';
import { getWorkloadLabel } from '../utils/workload';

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

function makeTempId(): string {
  return `ptmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function DashboardPage() {
  const {
    currentUser,
    selfWorkload,
    sortedPersonalTasks,
    personalTaskMetaById,
    addManualPersonalTaskTree,
    togglePersonalTaskDone,
    togglePersonalTaskStar,
    updatePersonalTaskAlarm,
    deletePersonalTask,
  } = useTrackFlow();

  // Task list filter & manual add dialog (supports L0 -> L1 -> L2 creation and adding under L0/L1 parents)
  const [filterMode, setFilterMode] = useState<'active' | 'all'>('active');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualParentTask, setManualParentTask] = useState<PersonalTask | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualTime, setManualTime] = useState('');
  const [manualAlarm, setManualAlarm] = useState('');
  const [manualPriority, setManualPriority] = useState<TaskPriority>('medium');
  const [manualStarred, setManualStarred] = useState(false);
  const [childDrafts, setChildDrafts] = useState<InitialPersonalTaskDraft[]>([]);
  const [isSavingManual, setIsSavingManual] = useState(false);

  // Determine each task's root ancestor so active task groups remain intact with their children
  const activeTreeTasks = useMemo(() => {
    const byId = new Map(sortedPersonalTasks.map((t) => [t.id, t]));
    const isRootActive = (task: PersonalTask): boolean => {
      let curr: PersonalTask | undefined = task;
      const seen = new Set<string>();
      while (curr?.parentTaskId && byId.has(curr.parentTaskId) && !seen.has(curr.id)) {
        seen.add(curr.id);
        curr = byId.get(curr.parentTaskId);
      }
      return (curr?.status ?? task.status) === 'active';
    };
    return sortedPersonalTasks.filter(isRootActive);
  }, [sortedPersonalTasks]);

  const visibleTasks = filterMode === 'active' ? activeTreeTasks : sortedPersonalTasks;

  // Actionable leaf counts align with workload summary
  const doneLeafCount = useMemo(
    () =>
      sortedPersonalTasks.filter(
        (t) => !personalTaskMetaById[t.id]?.hasChildren && t.status === 'done',
      ).length,
    [personalTaskMetaById, sortedPersonalTasks],
  );

  const manualParentDepth: TaskDepth = manualParentTask
    ? (personalTaskMetaById[manualParentTask.id]?.depth ?? 0)
    : 0;
  const primaryDraftDepth: TaskDepth = manualParentTask
    ? ((manualParentDepth >= 1 ? 2 : 1) as TaskDepth)
    : 0;
  const canAddNestedUnderPrimary = primaryDraftDepth < 2;

  const resetManualForm = () => {
    setManualTitle('');
    setManualTime('');
    setManualAlarm('');
    setManualPriority('medium');
    setManualStarred(false);
    setChildDrafts([]);
  };

  const openAddRootDialog = () => {
    setManualParentTask(null);
    resetManualForm();
    setManualOpen(true);
  };

  const openAddChildDialog = (parent: PersonalTask) => {
    const depth = personalTaskMetaById[parent.id]?.depth ?? 0;
    if (depth >= 2) {
      toast.error('Sub-subtasks (Level 2) cannot have deeper subtasks.');
      return;
    }
    setManualParentTask(parent);
    resetManualForm();
    setManualOpen(true);
  };

  const addNestedDraft = (parentTempId: string | null, depth: TaskDepth) => {
    if (depth > 2) return;
    setChildDrafts((prev) => [
      ...prev,
      {
        tempId: makeTempId(),
        parentTempId,
        depth,
        title: '',
        scheduledTime: null,
        alarmTime: null,
        priority: 'medium',
        starred: false,
      },
    ]);
  };

  const updateNestedDraft = (
    tempId: string,
    patch: Partial<
      Pick<InitialPersonalTaskDraft, 'title' | 'scheduledTime' | 'alarmTime' | 'priority' | 'starred'>
    >,
  ) => {
    setChildDrafts((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, ...patch } : item)),
    );
  };

  const removeNestedDraftCascade = (targetTempId: string) => {
    setChildDrafts((prev) => {
      const toRemove = new Set<string>([targetTempId]);
      let added = true;
      while (added) {
        added = false;
        for (const item of prev) {
          if (item.parentTempId && toRemove.has(item.parentTempId) && !toRemove.has(item.tempId)) {
            toRemove.add(item.tempId);
            added = true;
          }
        }
      }
      return prev.filter((item) => !toRemove.has(item.tempId));
    });
  };

  const handleAddManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = manualTitle.trim();
    if (!cleanTitle) return;

    const rootTempId = makeTempId();
    const rootDraft: InitialPersonalTaskDraft = {
      tempId: rootTempId,
      parentTempId: null,
      depth: primaryDraftDepth,
      title: cleanTitle,
      scheduledTime: manualTime || null,
      alarmTime: manualAlarm || null,
      priority: manualPriority,
      starred: manualStarred,
    };

    const validIds = new Set<string>([rootTempId]);
    const directKids = childDrafts.filter(
      (d) => d.parentTempId === null && d.title.trim().length > 0,
    );
    directKids.forEach((d) => validIds.add(d.tempId));

    const grandKids = childDrafts.filter(
      (d) =>
        d.parentTempId !== null &&
        validIds.has(d.parentTempId) &&
        d.title.trim().length > 0,
    );

    const payload: InitialPersonalTaskDraft[] = [
      rootDraft,
      ...directKids.map((d) => ({
        ...d,
        parentTempId: rootTempId,
        depth: (primaryDraftDepth + 1) as TaskDepth,
      })),
      ...grandKids.map((d) => ({
        ...d,
        depth: 2 as TaskDepth,
      })),
    ];

    setIsSavingManual(true);
    try {
      await addManualPersonalTaskTree(payload, manualParentTask?.id ?? null);
      const count = payload.length;
      toast.success(
        manualParentTask
          ? `Added ${count === 1 ? getPersonalChildLevelLabel(manualParentDepth)?.toLowerCase() ?? 'subtask' : `${count} subtasks`}.`
          : count === 1
          ? 'Task added.'
          : `Saved task with ${count - 1} nested subtask${count - 1 === 1 ? '' : 's'}.`,
      );
      resetManualForm();
      setManualParentTask(null);
      setManualOpen(false);
    } catch {
      toast.error('Failed to add task.');
    } finally {
      setIsSavingManual(false);
    }
  };

  const directChildDrafts = childDrafts.filter((d) => d.parentTempId === null);

  return (
    <div className="space-y-6">
      {/* Page Intro & Action */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Welcome, {currentUser?.name?.split(' ')[0] || 'there'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track your tasks, subtasks &amp; sub-subtasks, or use{' '}
            <Link to="/quick-capture" className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
              Quick Capture
            </Link>{' '}
            for AI planning.
          </p>
        </div>

        <Button type="button" onClick={openAddRootDialog}>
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
                {selfWorkload.personalActiveCount}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                active ({doneLeafCount} done)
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

      {/* Saved Personal Tasks (0 -> 1 -> 2 Hierarchy) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <div>
            <CardTitle>Your Tasks</CardTitle>
            <CardDescription>
              Grouped by Task → Subtask → Sub-subtask, sorted by time, star, and priority.
            </CardDescription>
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
              Active ({activeTreeTasks.length})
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
            <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {filterMode === 'active' ? 'No active personal tasks yet.' : 'No personal tasks yet.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click Add Task to create tasks &amp; subtasks manually, or try Quick Capture for AI planning.
              </p>
              <div className="pt-1 flex justify-center gap-2">
                <Button type="button" size="sm" onClick={openAddRootDialog}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Task
                </Button>
                <Link
                  to="/quick-capture"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Open Quick Capture
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleTasks.map((task, index) => {
                const meta = personalTaskMetaById[task.id];
                const depth: TaskDepth = meta?.depth ?? 0;
                const hasChildren = Boolean(meta?.hasChildren);
                const completionPct = meta?.completionPct ?? (task.status === 'done' ? 100 : 0);
                const childNoun = depth === 0 ? 'subtasks' : 'sub-subtasks';
                const childSingular = depth === 0 ? 'subtask' : 'sub-subtask';
                const childBtnLabel = getPersonalChildLevelLabel(depth);
                const pctLabel =
                  hasChildren && meta
                    ? formatCompletionPctLabel(meta.childrenDoneCount, meta.childrenCount)
                    : null;

                return (
                  <div
                    key={task.id}
                    data-personal-depth={depth}
                    data-has-children={hasChildren ? 'true' : 'false'}
                    className={cn(
                      'flex flex-col gap-3 rounded-xl border transition-colors sm:flex-row sm:items-center sm:justify-between',
                      depth === 0 &&
                        'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4',
                      depth === 0 && index > 0 && 'mt-4',
                      depth === 1 &&
                        'ml-4 sm:ml-8 border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/75 dark:bg-indigo-950/35 p-3.5 sm:px-4',
                      depth === 2 &&
                        'ml-8 sm:ml-14 border-teal-200/80 dark:border-teal-900/60 bg-teal-50/80 dark:bg-teal-950/30 p-3 sm:px-4',
                    )}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {hasChildren ? (
                        <span
                          className="mt-0.5 text-slate-400 shrink-0"
                          title={
                            task.status === 'done'
                              ? 'Auto-completed because all subtasks finished'
                              : 'Auto-completes when all subtasks are completed'
                          }
                          aria-label={
                            task.status === 'done'
                              ? `"${task.title}" auto-completed`
                              : `"${task.title}" waits for subtasks`
                          }
                        >
                          {task.status === 'done' ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Lock className="h-5 w-5 text-slate-400" />
                          )}
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={
                            task.status === 'done'
                              ? `Mark "${task.title}" active`
                              : `Mark "${task.title}" done`
                          }
                          onClick={() => void togglePersonalTaskDone(task.id)}
                          className="mt-0.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer shrink-0"
                        >
                          {task.status === 'done' ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Circle className="h-5 w-5" />
                          )}
                        </button>
                      )}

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

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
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
                          {hasChildren && meta && pctLabel && (
                            <span
                              data-testid={`personal-parent-progress-${task.id}`}
                              className={cn(
                                'text-xs font-semibold tabular-nums',
                                completionPct >= 100
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-indigo-600 dark:text-indigo-400',
                              )}
                            >
                              {pctLabel} completed · {meta.childrenDoneCount}/{meta.childrenCount}{' '}
                              {childNoun}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                          {task.scheduledTime && (
                            <span className="font-mono tabular-nums">{task.scheduledTime}</span>
                          )}
                          <span className={cn('capitalize', priorityLabelColor(task.priority))}>
                            {task.priority}
                          </span>
                          {task.notes && <span className="truncate max-w-md">{task.notes}</span>}
                        </div>

                        {hasChildren && meta && (
                          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                            <div
                              className={cn(
                                'h-1.5 w-36 sm:w-44 overflow-hidden rounded-full',
                                depth === 1
                                  ? 'bg-indigo-200/70 dark:bg-indigo-900/50'
                                  : 'bg-slate-100 dark:bg-slate-800',
                              )}
                            >
                              <div
                                className={cn(
                                  'h-full transition-all',
                                  completionPct >= 100 ? 'bg-emerald-500' : 'bg-indigo-600',
                                )}
                                style={{ width: `${completionPct}%` }}
                              />
                            </div>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {meta.hasIncompleteChildren
                                ? `Auto-completes after ${meta.incompleteChildrenCount} remaining ${
                                    meta.incompleteChildrenCount === 1 ? childSingular : childNoun
                                  }`
                                : `All ${childNoun} completed`}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-12 sm:pl-0 shrink-0">
                      {childBtnLabel && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => openAddChildDialog(task)}
                          className="h-8 px-2 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {childBtnLabel}
                        </Button>
                      )}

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
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Manual Add Task / Subtask / Sub-subtask Dialog */}
      <Dialog
        open={manualOpen}
        onOpenChange={(open) => {
          setManualOpen(open);
          if (!open) {
            setManualParentTask(null);
            resetManualForm();
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {manualParentTask
                ? `Add ${getPersonalChildLevelLabel(manualParentDepth) ?? 'Subtask'}`
                : 'Add Personal Task'}
            </DialogTitle>
            <DialogDescription>
              {manualParentTask
                ? `Adding under "${manualParentTask.title}". ${
                    canAddNestedUnderPrimary
                      ? 'You can also nest Sub-subtasks (Level 2) underneath.'
                      : 'Level 2 Sub-subtasks cannot have deeper levels.'
                  }`
                : 'Create a task with optional time, star, alarm, and nested Subtasks (Level 1) / Sub-subtasks (Level 2).'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddManualSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="manual-title">
                {manualParentTask
                  ? `${getPersonalChildLevelLabel(manualParentDepth) ?? 'Subtask'} title`
                  : 'Task title'}
              </label>
              <Input
                id="manual-title"
                required
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder={
                  manualParentTask
                    ? primaryDraftDepth === 1
                      ? 'e.g. Draft introduction section'
                      : 'e.g. Proofread abstract'
                    : 'e.g. Submit assignment report'
                }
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

            {/* Optional nested Subtasks / Sub-subtasks inside dialog (strict max depth 2) */}
            {canAddNestedUnderPrimary && (
              <div className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {primaryDraftDepth === 0
                        ? 'Subtasks & Sub-subtasks (optional · Level 1 & 2)'
                        : 'Sub-subtasks (optional · Level 2)'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {primaryDraftDepth === 0
                        ? 'Parent task auto-completes once all added subtasks finish.'
                        : 'This subtask auto-completes once all sub-subtasks finish.'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => addNestedDraft(null, (primaryDraftDepth + 1) as TaskDepth)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {primaryDraftDepth === 0 ? 'Add Subtask' : 'Add Sub-subtask'}
                  </Button>
                </div>

                {directChildDrafts.length > 0 && (
                  <div className="space-y-2">
                    {directChildDrafts.map((sub, subIdx) => {
                      const level2Kids = childDrafts.filter(
                        (t) => t.parentTempId === sub.tempId,
                      );
                      const isDirectSubSub = primaryDraftDepth === 1;
                      return (
                        <div
                          key={sub.tempId}
                          className={cn(
                            'rounded-lg border p-2.5 space-y-2',
                            isDirectSubSub
                              ? 'border-teal-200/80 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/30'
                              : 'border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30',
                          )}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <CornerDownRight
                              className={cn(
                                'h-3.5 w-3.5 shrink-0',
                                isDirectSubSub ? 'text-teal-600' : 'text-indigo-500',
                              )}
                            />
                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                              {isDirectSubSub ? 'Sub-subtask' : 'Subtask'}
                            </span>
                            <Input
                              value={sub.title}
                              onChange={(e) =>
                                updateNestedDraft(sub.tempId, { title: e.target.value })
                              }
                              placeholder={
                                isDirectSubSub
                                  ? `Sub-subtask ${subIdx + 1} title`
                                  : `Subtask ${subIdx + 1} title`
                              }
                              aria-label={`${isDirectSubSub ? 'Sub-subtask' : 'Subtask'} ${subIdx + 1} title`}
                              className="h-8 text-xs flex-1 min-w-[140px] bg-white dark:bg-slate-900"
                            />
                            <input
                              type="time"
                              aria-label={`${isDirectSubSub ? 'Sub-subtask' : 'Subtask'} ${subIdx + 1} time`}
                              value={sub.scheduledTime ?? ''}
                              onChange={(e) =>
                                updateNestedDraft(sub.tempId, {
                                  scheduledTime: e.target.value || null,
                                })
                              }
                              className="h-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs"
                            />
                            <select
                              aria-label={`${isDirectSubSub ? 'Sub-subtask' : 'Subtask'} ${subIdx + 1} priority`}
                              value={sub.priority}
                              onChange={(e) =>
                                updateNestedDraft(sub.tempId, {
                                  priority: e.target.value as TaskPriority,
                                })
                              }
                              className="h-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs"
                            >
                              <option value="high">High</option>
                              <option value="medium">Medium</option>
                              <option value="low">Low</option>
                            </select>
                            {!isDirectSubSub && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => addNestedDraft(sub.tempId, 2)}
                                className="h-8 px-2 text-xs"
                              >
                                <Plus className="h-3 w-3" />
                                Sub-subtask
                              </Button>
                            )}
                            <button
                              type="button"
                              aria-label={`Remove ${sub.title || `item ${subIdx + 1}`}`}
                              onClick={() => removeNestedDraftCascade(sub.tempId)}
                              className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {/* Level 2 Sub-subtasks under L1 Subtask (Strict Max Depth: NO add child button) */}
                          {!isDirectSubSub && level2Kids.length > 0 && (
                            <div className="ml-5 border-l-2 border-teal-200 dark:border-teal-800 pl-3 space-y-1.5">
                              {level2Kids.map((sub2, sub2Idx) => (
                                <div
                                  key={sub2.tempId}
                                  className="flex flex-wrap items-center gap-2 rounded-md border border-teal-200/70 dark:border-teal-900/50 bg-teal-50/80 dark:bg-teal-950/30 p-2"
                                >
                                  <CornerDownRight className="h-3 w-3 text-teal-600 shrink-0" />
                                  <span className="text-[11px] text-teal-700 dark:text-teal-300 shrink-0">
                                    Sub-subtask
                                  </span>
                                  <Input
                                    value={sub2.title}
                                    onChange={(e) =>
                                      updateNestedDraft(sub2.tempId, { title: e.target.value })
                                    }
                                    placeholder={`Sub-subtask ${sub2Idx + 1} title`}
                                    aria-label={`Sub-subtask ${sub2Idx + 1} title`}
                                    className="h-8 text-xs flex-1 min-w-[130px] bg-white dark:bg-slate-900"
                                  />
                                  <input
                                    type="time"
                                    aria-label={`Sub-subtask ${sub2Idx + 1} time`}
                                    value={sub2.scheduledTime ?? ''}
                                    onChange={(e) =>
                                      updateNestedDraft(sub2.tempId, {
                                        scheduledTime: e.target.value || null,
                                      })
                                    }
                                    className="h-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs"
                                  />
                                  <select
                                    aria-label={`Sub-subtask ${sub2Idx + 1} priority`}
                                    value={sub2.priority}
                                    onChange={(e) =>
                                      updateNestedDraft(sub2.tempId, {
                                        priority: e.target.value as TaskPriority,
                                      })
                                    }
                                    className="h-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs"
                                  >
                                    <option value="high">High</option>
                                    <option value="medium">Medium</option>
                                    <option value="low">Low</option>
                                  </select>
                                  <button
                                    type="button"
                                    aria-label={`Remove sub-subtask ${sub2.title || sub2Idx + 1}`}
                                    onClick={() => removeNestedDraftCascade(sub2.tempId)}
                                    className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setManualOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingManual || !manualTitle.trim()}>
                {isSavingManual ? 'Saving…' : 'Save Task'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
