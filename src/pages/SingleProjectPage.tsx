import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  CornerDownRight,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/Dialog';
import { Input, Textarea } from '../components/ui/Input';
import { cn } from '../components/ui/cn';
import { FloatingProjectAiDock, type ProjectAiChatTurn } from '../components/FloatingProjectAiDock';
import { VoiceMicButton } from '../components/VoiceMicButton';
import { useTrackFlow } from '../context/TrackFlowContext';
import type {
  AiProjectTaskDraft,
  ProjectAiConversationSummary,
  ProjectTask,
  TaskPriority,
  WorkloadStatus,
} from '../types/trackflow';
import { buildProjectCandidates, getWorkloadLabel } from '../utils/workload';
import {
  canAdminAcceptProjectTask,
  canUserSubmitProjectTask,
  getProjectInviteStateForPerson,
} from '../utils/projectPermissions';
import {
  analyzeProjectTasksGTD,
  computeDueDateFromDays,
  formatCompletionPctLabel,
  getChildLevelLabel,
  getForbiddenDependencyTaskIds,
  getNextActionForMember,
  sanitizeProjectTaskDependencies,
} from '../utils/gtd';

type ProjectTab = 'overview' | 'tasks' | 'members' | 'chat';

function workloadTextColor(status: WorkloadStatus): string {
  if (status === 'free') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function workloadBarColor(status: WorkloadStatus): string {
  if (status === 'free') return 'bg-emerald-500';
  if (status === 'medium') return 'bg-amber-500';
  return 'bg-red-500';
}

export function SingleProjectPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const {
    currentUser,
    projects,
    projectInvites,
    projectMembersByProject,
    projectTasksByProject,
    projectMessagesByProject,
    networkPeople,
    networkWorkloads,
    selfWorkload,
    deleteProject,
    sendProjectInvite,
    cancelProjectInvite,
    removeProjectMember,
    addProjectTaskManual,
    confirmProjectTaskDrafts,
    updateProjectTask,
    submitProjectTask,
    acceptProjectTask,
    returnProjectTaskToTodo,
    deleteProjectTask,
    sendProjectMessage,
  } = useTrackFlow();

  const [activeTab, setActiveTab] = useState<ProjectTab>('overview');
  const [confirmDeleteProjectOpen, setConfirmDeleteProjectOpen] = useState(false);

  // Manual Add / Edit Task state (Admin-only)
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [manualParentTaskId, setManualParentTaskId] = useState<string | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualRoleTag, setManualRoleTag] = useState('');
  const [manualPriority, setManualPriority] = useState<TaskPriority>('medium');
  const [manualDueDate, setManualDueDate] = useState('');
  const [manualDependsOnIds, setManualDependsOnIds] = useState<string[]>([]);
  const [manualAssigneeId, setManualAssigneeId] = useState('');

  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPriority, setEditPriority] = useState<TaskPriority>('medium');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDependsOnIds, setEditDependsOnIds] = useState<string[]>([]);

  // Project AI Chatbot state (Tasks tab)
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiHistory, setAiHistory] = useState<ProjectAiChatTurn[]>([]);
  const [conversationSummary, setConversationSummary] = useState<ProjectAiConversationSummary | null>(null);
  const [proposedDrafts, setProposedDrafts] = useState<AiProjectTaskDraft[]>([]);
  const [isConfirmingDrafts, setIsConfirmingDrafts] = useState(false);

  // Team Chat state
  const [chatText, setChatText] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const project = projects.find((p) => p.id === projectId);
  const members = useMemo(
    () => (project ? projectMembersByProject[project.id] ?? [] : []),
    [project, projectMembersByProject],
  );
  const tasks = useMemo(
    () => (project ? projectTasksByProject[project.id] ?? [] : []),
    [project, projectTasksByProject],
  );
  const messages = useMemo(
    () => (project ? projectMessagesByProject[project.id] ?? [] : []),
    [project, projectMessagesByProject],
  );

  useEffect(() => {
    if (!project?.id) {
      setConversationSummary(null);
      return;
    }
    try {
      const saved = window.localStorage.getItem(`trackflow_ai_summary_${project.id}`);
      setConversationSummary(saved ? (JSON.parse(saved) as ProjectAiConversationSummary) : null);
    } catch {
      setConversationSummary(null);
    }
  }, [project?.id]);

  const persistConversationSummary = (next: ProjectAiConversationSummary | null) => {
    setConversationSummary(next);
    if (!project?.id) return;
    try {
      const storageKey = `trackflow_ai_summary_${project.id}`;
      if (next) {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } else {
        window.localStorage.removeItem(storageKey);
      }
    } catch {
      // Ignore storage quota errors
    }
  };

  const candidates = useMemo(() => {
    return buildProjectCandidates({
      members,
      networkSummaries: networkWorkloads,
      selfSummary: currentUser
        ? {
            userId: currentUser.id,
            workloadPct: selfWorkload.workloadPct,
            workloadStatus: selfWorkload.workloadStatus,
          }
        : undefined,
    });
  }, [members, networkWorkloads, currentUser, selfWorkload]);

  const projectPendingInvites = useMemo(
    () =>
      project
        ? projectInvites.filter((inv) => inv.projectId === project.id && inv.status === 'pending')
        : [],
    [project, projectInvites],
  );

  const availableNetworkToInvite = useMemo(() => {
    return networkWorkloads.filter((nw) => {
      const state = getProjectInviteStateForPerson(
        { id: nw.personId, linkedUserId: nw.linkedUserId ?? null, name: nw.name },
        members,
        projectPendingInvites,
      );
      return state !== 'member';
    });
  }, [networkWorkloads, members, projectPendingInvites]);

  const isAdmin = Boolean(project && currentUser?.id === project.adminId);

  const { sortedTasks, metaById } = useMemo(
    () =>
      analyzeProjectTasksGTD(tasks, {
        viewerUserId: currentUser?.id,
        viewerIsAdmin: isAdmin,
      }),
    [tasks, currentUser?.id, isAdmin],
  );

  const myNextAction = useMemo(
    () => (!isAdmin ? getNextActionForMember(sortedTasks, metaById, currentUser?.id) : null),
    [isAdmin, sortedTasks, metaById, currentUser?.id],
  );

  const forbiddenAddDepIds = useMemo(
    () => getForbiddenDependencyTaskIds({ parentTaskId: manualParentTaskId, tasks }),
    [manualParentTaskId, tasks],
  );
  const eligibleAddDeps = useMemo(
    () => tasks.filter((t) => t.status !== 'done' && !forbiddenAddDepIds.has(t.id)),
    [tasks, forbiddenAddDepIds],
  );

  const forbiddenEditDepIds = useMemo(
    () =>
      editingTask
        ? getForbiddenDependencyTaskIds({ taskId: editingTask.id, tasks })
        : new Set<string>(),
    [editingTask, tasks],
  );
  const eligibleEditDeps = useMemo(
    () => (editingTask ? tasks.filter((t) => !forbiddenEditDepIds.has(t.id)) : []),
    [editingTask, tasks, forbiddenEditDepIds],
  );

  if (!project) {
    return (
      <div className="space-y-4">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Projects
        </Link>
        <Card>
          <CardContent className="py-12 text-center">
            <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Project not found
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              It may have been deleted or you don&apos;t have access to it.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const todoCount = tasks.filter((t) => t.status === 'todo').length;
  const submittedCount = tasks.filter((t) => t.status === 'submitted').length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;

  const handleDeleteProject = async () => {
    await deleteProject(project.id);
    toast.success('Project deleted.');
    navigate('/projects');
  };

  const toggleManualDependency = (taskId: string) => {
    setManualDependsOnIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId],
    );
  };

  const toggleEditDependency = (taskId: string) => {
    setEditDependsOnIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId],
    );
  };

  const openAddTaskDialog = (parentTaskId: string | null = null) => {
    setManualParentTaskId(parentTaskId);
    setManualTitle('');
    setManualDesc('');
    setManualRoleTag('');
    setManualPriority('medium');
    setManualDueDate('');
    setManualDependsOnIds([]);
    setManualAssigneeId('');
    setAddTaskOpen(true);
  };

  const handleManualTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    await addProjectTaskManual(project.id, {
      title: manualTitle.trim(),
      description: manualDesc.trim(),
      roleTag: manualRoleTag.trim(),
      priority: manualPriority,
      dueDate: manualDueDate.trim() || null,
      dependsOnTaskIds: manualDependsOnIds,
      parentTaskId: manualParentTaskId,
      assigneeMemberId: manualAssigneeId || null,
    });
    toast.success(manualParentTaskId ? 'Subtask added to project.' : 'Task added to project.');
    setManualParentTaskId(null);
    setManualTitle('');
    setManualDesc('');
    setManualRoleTag('');
    setManualPriority('medium');
    setManualDueDate('');
    setManualDependsOnIds([]);
    setManualAssigneeId('');
    setAddTaskOpen(false);
  };

  const openEditTask = (task: ProjectTask) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDesc(task.description);
    setEditPriority(task.priority);
    setEditDueDate(task.dueDate ?? '');
    setEditDependsOnIds(
      sanitizeProjectTaskDependencies({
        taskId: task.id,
        candidateDepIds: task.dependsOnTaskIds ?? [],
        tasks,
      }),
    );
  };

  const handleSaveTaskEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editTitle.trim()) return;
    const editingHasChildren = Boolean(metaById[editingTask.id]?.hasChildren);
    await updateProjectTask(project.id, editingTask.id, {
      title: editTitle.trim(),
      description: editDesc.trim(),
      priority: editPriority,
      ...(editingHasChildren ? {} : { dueDate: editDueDate.trim() || null }),
      dependsOnTaskIds: editDependsOnIds.filter((id) => id !== editingTask.id),
    });
    toast.success('Task updated.');
    setEditingTask(null);
  };

  const handleReassignTask = async (taskId: string, newMemberId: string) => {
    if (!isAdmin) return;
    const member = members.find((m) => m.id === newMemberId) ?? null;
    await updateProjectTask(project.id, taskId, {
      assigneeMemberId: member?.id ?? null,
      assigneeName: member?.name ?? null,
      assigneeLinkedUserId: member?.linkedUserId ?? null,
    });
    toast.success(member ? `Assigned to ${member.name}.` : 'Task unassigned.');
  };

  const handleAskProjectAi = async (promptOverride?: string) => {
    const queryText = (promptOverride ?? aiInput).trim();
    if (!queryText) return;

    setAiLoading(true);
    setAiError(null);
    if (!promptOverride) setAiInput('');

    setAiHistory((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', text: queryText },
    ]);

    try {
      const taskTitleById = new Map(tasks.map((t) => [t.id, t.title]));
      const res = await fetch('/api/ai/project-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: queryText,
          projectName: project.name,
          projectDescription: project.description,
          conversationSummary,
          members: candidates,
          existingTasks: tasks.map((t) => ({
            title: t.title,
            parentTitle: t.parentTaskId ? taskTitleById.get(t.parentTaskId) ?? null : null,
            status: t.status,
            depth: metaById[t.id]?.depth ?? 0,
            dueDate: metaById[t.id]?.effectiveDueDate ?? t.dueDate ?? null,
            assigneeName:
              metaById[t.id]?.inheritedPerformerNames.join(', ') || t.assigneeName || null,
          })),
        }),
      });
      const rawText = await res.text();
      let data: {
        assistantMessage?: string;
        proposedTasks?: AiProjectTaskDraft[];
        updatedSummary?: ProjectAiConversationSummary;
        error?: string;
      } = {};
      if (rawText.trim()) {
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          throw new Error(
            res.ok
              ? 'Project AI returned an unexpected response format. Please try asking again.'
              : `Project AI could not finish that request right now (HTTP ${res.status}). Please try again.`,
          );
        }
      }
      if (!res.ok) {
        throw new Error(data.error || `Project AI request failed (HTTP ${res.status}).`);
      }

      if (data.updatedSummary) {
        persistConversationSummary(data.updatedSummary);
      }
      const reply = data.assistantMessage || 'Prepared project task suggestions.';
      setAiHistory((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: 'assistant', text: reply },
      ]);
      if (Array.isArray(data.proposedTasks) && data.proposedTasks.length > 0) {
        setProposedDrafts(data.proposedTasks);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Project AI failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleConfirmProposedTasks = async () => {
    if (!isAdmin) {
      toast.error('Only the project Admin can confirm and save tasks.');
      return;
    }
    if (proposedDrafts.length === 0) return;
    setIsConfirmingDrafts(true);
    try {
      await confirmProjectTaskDrafts(project.id, proposedDrafts);
      const savedTitles = proposedDrafts.map((d) => d.title);
      if (conversationSummary) {
        persistConversationSummary({
          ...conversationSummary,
          lastCreatedTaskTitles: Array.from(
            new Set([...conversationSummary.lastCreatedTaskTitles, ...savedTitles]),
          ).slice(-8),
          updatedAt: new Date().toISOString(),
        });
      }
      toast.success(`Added ${proposedDrafts.length} task${proposedDrafts.length === 1 ? '' : 's'} to ${project.name}.`);
      setProposedDrafts([]);
    } catch {
      toast.error('Failed to confirm project tasks.');
    } finally {
      setIsConfirmingDrafts(false);
    }
  };

  const handleUpdateDraftAssignee = (draftId: string, newMemberId: string) => {
    const candidate = candidates.find((c) => c.memberId === newMemberId);
    setProposedDrafts((prev) =>
      prev.map((d) =>
        d.id === draftId
          ? {
              ...d,
              assigneeMemberId: candidate?.memberId ?? null,
              assigneeName: candidate?.name ?? null,
              assigneeWorkloadPct: candidate?.workloadPct ?? 0,
              assigneeWorkloadStatus: candidate?.workloadStatus ?? 'free',
            }
          : d,
      ),
    );
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    const text = chatText.trim();
    setChatText('');
    await sendProjectMessage(project.id, text);
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const tabs: Array<{ id: ProjectTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'tasks', label: `Tasks (${tasks.length})` },
    { id: 'members', label: `Members (${members.length})` },
    { id: 'chat', label: 'Team Chat' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <Link
            to="/projects"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Projects
          </Link>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {project.name}
          </h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              {isAdmin ? 'You are Project Admin' : `Admin: ${project.adminName}`}
            </span>
            <span className="tabular-nums">{members.length} members</span>
            <span className="tabular-nums">
              {doneCount}/{tasks.length} tasks done
            </span>
          </div>
        </div>

        {isAdmin && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmDeleteProjectOpen(true)}
            className="text-red-600 border-red-200 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/30"
          >
            <Trash2 className="h-4 w-4" />
            Delete Project
          </Button>
        )}
      </div>

      {/* ONLY 4 Tabs: Overview, Tasks, Members, Team Chat */}
      <div
        role="tablist"
        aria-label="Project sections"
        className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto"
      >
        {tabs.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'whitespace-nowrap border-b-2 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer',
                isSelected
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card>
              <CardContent className="pt-5">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  To Do
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums">{todoCount}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Awaiting Review
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                  {submittedCount}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Accepted Done
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {doneCount}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Team Size
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums">{members.length}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>About this Project</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {project.description || 'No description provided yet.'}
              </p>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Member Workload Snapshot
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {candidates.map((c) => (
                    <div
                      key={c.memberId}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {c.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {c.roleTitle}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'text-xs font-semibold tabular-nums shrink-0',
                            workloadTextColor(c.workloadStatus),
                          )}
                        >
                          {c.workloadPct}% {getWorkloadLabel(c.workloadStatus)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={cn('h-full', workloadBarColor(c.workloadStatus))}
                          style={{ width: `${c.workloadPct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: TASKS (Admin sees floating bottom Project AI dock + Manual Add + Full Controls; Normal Members see ONLY Project Tasks & 'I did that') */}
      {activeTab === 'tasks' && (
        <div className={cn('space-y-6', isAdmin && 'pb-44 sm:pb-48')}>
          {/* Saved Project Tasks List (GTD Ordered) */}
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between space-y-0">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <CardTitle>Project Tasks</CardTitle>
                  {isAdmin && submittedCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                      <Clock className="h-3 w-3" />
                      {submittedCount} awaiting your acceptance
                    </span>
                  )}
                </div>
                <CardDescription>
                  {isAdmin
                    ? 'Ordered by GTD priority & dependencies. Accept leaf submissions with "I accepted it" — parent tasks auto-complete when their subtasks finish.'
                    : 'Ordered by GTD readiness & importance. Click "I did that" to submit ready work for Admin acceptance.'}
                </CardDescription>
              </div>
              {isAdmin && (
                <Button type="button" variant="outline" size="sm" onClick={() => openAddTaskDialog(null)}>
                  <Plus className="h-4 w-4" />
                  Add Task
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {!isAdmin && myNextAction && (
                <div className="flex flex-col gap-3 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/50 dark:bg-indigo-950/25 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      Your GTD Next Action
                    </p>
                    {metaById[myNextAction.id]?.parentChainTitles.length > 0 && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {metaById[myNextAction.id].parentChainTitles.join(' › ')}
                      </p>
                    )}
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {myNextAction.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                      {metaById[myNextAction.id]?.dueInfo && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {metaById[myNextAction.id].dueInfo?.label}
                        </span>
                      )}
                      {metaById[myNextAction.id]?.unblocksCount > 0 && (
                        <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                          Unblocks {metaById[myNextAction.id].unblocksCount} teammate task{metaById[myNextAction.id].unblocksCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={async () => {
                      await submitProjectTask(project.id, myNextAction.id);
                      toast.success(`Submitted "${myNextAction.title}" for Admin acceptance!`);
                    }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    I did that
                  </Button>
                </div>
              )}

              {tasks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  {isAdmin
                    ? 'No tasks yet. Use the floating Project AI bar below or click Add Task.'
                    : 'No tasks have been added by the project Admin yet.'}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {sortedTasks.map((task, index) => {
                    const meta = metaById[task.id];
                    const depth = meta?.depth ?? 0;
                    const childLabel = getChildLevelLabel(depth);
                    const hasChildren = Boolean(meta?.hasChildren);
                    const isBlocked = Boolean(meta?.isBlocked);
                    const completionPct = meta?.completionPct ?? (task.status === 'done' ? 100 : 0);
                    const childNoun = depth === 0 ? 'subtasks' : 'sub-subtasks';
                    const childSingular = depth === 0 ? 'subtask' : 'sub-subtask';
                    const pctLabel = hasChildren && meta
                      ? formatCompletionPctLabel(meta.childrenDoneCount, meta.childrenCount)
                      : null;

                    const matchedCandidate = candidates.find(
                      (c) => c.memberId === task.assigneeMemberId,
                    );
                    const isAssignedToMe = Boolean(
                      currentUser?.id && task.assigneeLinkedUserId === currentUser.id,
                    );
                    const memberCanSubmit = canUserSubmitProjectTask(
                      task,
                      currentUser?.id,
                      isAdmin,
                      isBlocked,
                      hasChildren,
                    );
                    const adminCanAccept = canAdminAcceptProjectTask(task, isAdmin, hasChildren);
                    const isNextForViewer = Boolean(myNextAction && myNextAction.id === task.id);

                    return (
                      <div
                        key={task.id}
                        data-task-depth={depth}
                        data-has-children={hasChildren ? 'true' : 'false'}
                        className={cn(
                          'flex flex-col gap-4 rounded-xl border transition-colors sm:flex-row sm:items-center sm:justify-between',
                          depth === 0 &&
                            'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5',
                          depth === 0 && index > 0 && 'mt-5',
                          depth === 1 &&
                            'ml-4 sm:ml-8 border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/75 dark:bg-indigo-950/35 p-4 sm:px-5 sm:py-4',
                          depth === 2 &&
                            'ml-8 sm:ml-14 border-teal-200/80 dark:border-teal-900/60 bg-teal-50/80 dark:bg-teal-950/30 p-3.5 sm:px-4 sm:py-4',
                          isBlocked && task.status === 'todo' && !hasChildren && 'opacity-75',
                        )}
                      >
                        <div className="flex items-start gap-3.5 min-w-0 flex-1">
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
                          ) : isAdmin ? (
                            <button
                              type="button"
                              aria-label={
                                task.status === 'done'
                                  ? `Reopen "${task.title}"`
                                  : task.status === 'submitted'
                                  ? `Accept "${task.title}"`
                                  : `Mark "${task.title}" done`
                              }
                              onClick={() => {
                                if (task.status === 'submitted') {
                                  void acceptProjectTask(project.id, task.id).then(() =>
                                    toast.success(`Accepted "${task.title}"!`),
                                  );
                                } else {
                                  void updateProjectTask(project.id, task.id, {
                                    status: task.status === 'done' ? 'todo' : 'done',
                                  });
                                }
                              }}
                              className="mt-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer shrink-0"
                            >
                              {task.status === 'done' ? (
                                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                              ) : task.status === 'submitted' ? (
                                <Clock className="h-5 w-5 text-amber-500 dark:text-amber-400" />
                              ) : isBlocked ? (
                                <Lock className="h-5 w-5 text-slate-400" />
                              ) : (
                                <Circle className="h-5 w-5" />
                              )}
                            </button>
                          ) : (
                            <span className="mt-0.5 text-slate-400 shrink-0" aria-hidden="true">
                              {task.status === 'done' ? (
                                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                              ) : task.status === 'submitted' ? (
                                <Clock className="h-5 w-5 text-amber-500 dark:text-amber-400" />
                              ) : isBlocked ? (
                                <Lock className="h-5 w-5 text-slate-400" />
                              ) : (
                                <Circle className="h-5 w-5" />
                              )}
                            </span>
                          )}

                          <div className="min-w-0 flex-1 space-y-2">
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
                              <span
                                className={cn(
                                  'text-sm font-medium',
                                  task.status === 'done'
                                    ? 'line-through text-slate-400 dark:text-slate-500'
                                    : 'text-slate-900 dark:text-slate-100',
                                )}
                              >
                                {task.title}
                              </span>
                              {isNextForViewer && (
                                <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                                  Next Action
                                </span>
                              )}
                              {task.roleTag && (
                                <span className="text-xs text-indigo-600 dark:text-indigo-400">
                                  {task.roleTag}
                                </span>
                              )}
                              <span className="text-xs capitalize text-slate-500 dark:text-slate-400">
                                {task.priority}
                              </span>
                              {hasChildren && meta && pctLabel && (
                                <span
                                  data-testid={`parent-progress-${task.id}`}
                                  className={cn(
                                    'text-xs font-semibold tabular-nums',
                                    completionPct >= 100
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-indigo-600 dark:text-indigo-400',
                                  )}
                                >
                                  {pctLabel} completed · {meta.childrenDoneCount}/{meta.childrenCount} {childNoun}
                                </span>
                              )}
                              {meta?.dueInfo && (
                                <span
                                  data-testid={`task-due-${task.id}`}
                                  title={
                                    hasChildren
                                      ? `Auto-inherited latest due date from ${childNoun}`
                                      : undefined
                                  }
                                  className={cn(
                                    'inline-flex items-center gap-1 text-xs tabular-nums',
                                    meta.dueInfo.tone === 'overdue'
                                      ? 'font-semibold text-red-600 dark:text-red-400'
                                      : meta.dueInfo.tone === 'soon'
                                      ? 'font-medium text-amber-600 dark:text-amber-400'
                                      : 'text-slate-500 dark:text-slate-400',
                                  )}
                                >
                                  <Calendar className="h-3 w-3" />
                                  {meta.dueInfo.label}
                                  {hasChildren && (
                                    <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                                      (from {childNoun})
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>

                            {task.description && (
                              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                                {task.description}
                              </p>
                            )}

                            {hasChildren && (
                              <div className="flex items-center gap-2.5 pt-1">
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
                                      completionPct >= 100
                                        ? 'bg-emerald-500'
                                        : completionPct > 0
                                        ? 'bg-indigo-600 dark:bg-indigo-500'
                                        : 'bg-slate-300 dark:bg-slate-700',
                                    )}
                                    style={{ width: `${completionPct}%` }}
                                  />
                                </div>
                                {meta?.hasIncompleteChildren && (
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Auto-completes after {meta.incompleteChildrenCount} remaining {childSingular}
                                    {meta.incompleteChildrenCount === 1 ? '' : 's'}
                                  </span>
                                )}
                              </div>
                            )}

                            {((meta && meta.blockingTaskTitles.length > 0) ||
                              (meta && meta.unblocksCount > 0 && task.status !== 'done')) && (
                              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs">
                                {meta.blockingTaskTitles.length > 0 && (
                                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                    <Lock className="h-3 w-3 shrink-0" />
                                    Waiting on: {meta.blockingTaskTitles.join(', ')}
                                  </span>
                                )}
                                {!isBlocked && meta.unblocksCount > 0 && task.status !== 'done' && (
                                  <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                                    Unblocks {meta.unblocksCount} task{meta.unblocksCount === 1 ? '' : 's'}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 pl-8 sm:pl-0 shrink-0 max-w-full">
                          {hasChildren ? (
                            <span
                              data-testid={`task-performers-${task.id}`}
                              title={`Inherited automatically from ${childNoun}`}
                              className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                            >
                              <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <span>
                                {meta && meta.inheritedPerformerNames.length > 0
                                  ? `Performers: ${meta.inheritedPerformerNames.join(', ')}`
                                  : 'Performers: Assign in subtasks'}
                              </span>
                            </span>
                          ) : isAdmin ? (
                            <div
                              data-testid={`task-performers-${task.id}`}
                              className="inline-flex items-center gap-1.5 max-w-full min-w-0"
                            >
                              <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <select
                                aria-label={`Assignee for ${task.title}`}
                                value={task.assigneeMemberId ?? ''}
                                onChange={(e) => void handleReassignTask(task.id, e.target.value)}
                                className="h-8 max-w-full min-w-0 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs text-slate-700 dark:text-slate-200"
                              >
                                <option value="">Unassigned</option>
                                {candidates.map((c) => (
                                  <option key={c.memberId} value={c.memberId}>
                                    {c.name} ({c.workloadPct}% {getWorkloadLabel(c.workloadStatus)})
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <span
                              data-testid={`task-performers-${task.id}`}
                              className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                            >
                              <Users className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              <span>
                                {task.assigneeName
                                  ? `Performer: ${task.assigneeName}${isAssignedToMe ? ' (You)' : ''}`
                                  : 'Performer: Unassigned'}
                                {matchedCandidate ? ` · ${matchedCandidate.workloadPct}%` : ''}
                              </span>
                            </span>
                          )}

                          {/* Admin Review Actions on Submitted Leaf Tasks */}
                          {adminCanAccept && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {task.submittedByName && (
                                <span className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                                  Submitted by {task.submittedByName}
                                </span>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                                aria-label={`Accept "${task.title}"`}
                                onClick={async () => {
                                  await acceptProjectTask(project.id, task.id);
                                  toast.success(`Accepted "${task.title}"!`);
                                }}
                              >
                                <Check className="h-3.5 w-3.5" />
                                I accepted it
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                aria-label={`Send back "${task.title}"`}
                                onClick={async () => {
                                  await returnProjectTaskToTodo(project.id, task.id);
                                  toast.success(`Sent "${task.title}" back to To Do.`);
                                }}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Send back
                              </Button>
                            </div>
                          )}

                          {/* Member Status Badges & Submit Button (Leaf Tasks Only) */}
                          {!isAdmin && task.status === 'done' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {hasChildren ? 'Auto-completed · 100%' : 'Accepted · Done'}
                            </span>
                          )}

                          {!isAdmin && !hasChildren && task.status === 'submitted' && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                              <Clock className="h-3.5 w-3.5" />
                              Submitted · Waiting for Admin
                            </span>
                          )}

                          {!isAdmin && task.status === 'todo' && memberCanSubmit && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={`Submit "${task.title}"`}
                              onClick={async () => {
                                await submitProjectTask(project.id, task.id);
                                toast.success(`Submitted "${task.title}" for Admin acceptance!`);
                              }}
                            >
                              <Check className="h-3.5 w-3.5" />
                              I did that
                            </Button>
                          )}

                          {!isAdmin &&
                            !hasChildren &&
                            task.status === 'todo' &&
                            !memberCanSubmit &&
                            isBlocked &&
                            (isAssignedToMe || !task.assigneeLinkedUserId) && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                                <Lock className="h-3 w-3" />
                                Blocked
                              </span>
                            )}

                          {isAdmin && (
                            <>
                              {childLabel && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Add ${childLabel} under ${task.title}`}
                                  onClick={() => openAddTaskDialog(task.id)}
                                  className="h-7 px-2 text-xs text-indigo-600 dark:text-indigo-400"
                                >
                                  <Plus className="h-3 w-3" />
                                  {childLabel}
                                </Button>
                              )}
                              <span className="inline-flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Edit ${task.title}`}
                                  onClick={() => openEditTask(task)}
                                  className="rounded-md p-1.5 text-slate-400 hover:bg-white/80 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${task.title}`}
                                  onClick={() => void deleteProjectTask(project.id, task.id)}
                                  className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Floating Bottom-Centered Agentic Project AI Assistant (Admin-only) */}
          {isAdmin && (
            <FloatingProjectAiDock
              projectName={project.name}
              aiInput={aiInput}
              onAiInputChange={setAiInput}
              aiLoading={aiLoading}
              aiError={aiError}
              aiHistory={aiHistory}
              conversationSummary={conversationSummary}
              proposedDrafts={proposedDrafts}
              isConfirmingDrafts={isConfirmingDrafts}
              candidates={candidates}
              onSubmitPrompt={handleAskProjectAi}
              onConfirmDrafts={handleConfirmProposedTasks}
              onDiscardDrafts={() => setProposedDrafts([])}
              onUpdateDraftAssignee={handleUpdateDraftAssignee}
              onRemoveDraft={(draftId) =>
                setProposedDrafts((prev) => prev.filter((d) => d.id !== draftId))
              }
              onClearHistory={() => {
                setAiHistory([]);
                setAiError(null);
                persistConversationSummary(null);
              }}
            />
          )}
        </div>
      )}

      {/* TAB 3: MEMBERS */}
      {activeTab === 'members' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Project Members ({members.length})</CardTitle>
              <CardDescription>
                Live workload reflects each person&apos;s personal + project tasks.
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-slate-100 dark:divide-slate-800">
              {candidates.map((c) => {
                const memberRecord = members.find((m) => m.id === c.memberId);
                const isMemberAdmin = Boolean(memberRecord?.isProjectAdmin);
                return (
                  <div
                    key={c.memberId}
                    className="flex flex-col gap-3 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {c.name}
                        </p>
                        {isMemberAdmin && (
                          <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                            Admin
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{c.roleTitle}</p>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p
                          className={cn(
                            'text-xs font-semibold tabular-nums',
                            workloadTextColor(c.workloadStatus),
                          )}
                        >
                          {c.workloadPct}% {getWorkloadLabel(c.workloadStatus)}
                        </p>
                      </div>

                      {isAdmin && !isMemberAdmin && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void removeProjectMember(project.id, c.memberId)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle>Invite from Network</CardTitle>
                <CardDescription>
                  Send a project invitation to teammates in your Network. They join {project.name} immediately when they accept.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {availableNetworkToInvite.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    All people in your Network are already in this project. Connect with more people on the{' '}
                    <Link to="/network" className="text-indigo-600 dark:text-indigo-400 underline">
                      Network
                    </Link>{' '}
                    page.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {availableNetworkToInvite.map((nw) => {
                      const rawPerson = networkPeople.find((p) => p.id === nw.personId);
                      if (!rawPerson) return null;
                      const pendingInvite = projectPendingInvites.find(
                        (inv) =>
                          (rawPerson.linkedUserId && inv.inviteeId === rawPerson.linkedUserId) ||
                          inv.networkPersonId === rawPerson.id,
                      );
                      return (
                        <div
                          key={nw.personId}
                          className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div>
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {nw.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {nw.roleLabel} ·{' '}
                              <span className={cn('font-semibold tabular-nums', workloadTextColor(nw.workloadStatus))}>
                                {nw.workloadPct}% {getWorkloadLabel(nw.workloadStatus)}
                              </span>
                            </p>
                          </div>
                          {pendingInvite ? (
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                                <Clock className="h-3 w-3" />
                                Pending
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => void cancelProjectInvite(pendingInvite.id)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void sendProjectInvite(project.id, rawPerson)}
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              Invite
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* TAB 4: TEAM CHAT */}
      {activeTab === 'chat' && (
        <Card>
          <CardHeader>
            <CardTitle>Team Chat</CardTitle>
            <CardDescription>Real-time messages for everyone in {project.name}.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="h-80 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
              {messages.length === 0 ? (
                <p className="text-center text-sm text-slate-500 dark:text-slate-400 pt-24">
                  No messages yet. Start the conversation with your team!
                </p>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === currentUser?.id;
                  return (
                    <div
                      key={msg.id}
                      className={cn(
                        'flex flex-col gap-1 max-w-[80%]',
                        isMine ? 'ml-auto items-end' : 'items-start',
                      )}
                    >
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {msg.senderName}
                      </span>
                      <div
                        className={cn(
                          'rounded-xl px-3.5 py-2 text-sm',
                          isMine
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200',
                        )}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={handleSendChat} className="space-y-2.5">
              <div className="flex gap-2">
                <Input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Write a message to the team…"
                />
                <Button type="submit" disabled={!chatText.trim()}>
                  <Send className="h-4 w-4" />
                  Send
                </Button>
              </div>
              <VoiceMicButton
                onTranscript={(spoken) =>
                  setChatText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken))
                }
              />
            </form>
          </CardContent>
        </Card>
      )}

      {/* Manual Add Task / Subtask Dialog (Admin-only) */}
      {isAdmin && (
        <Dialog open={addTaskOpen} onOpenChange={setAddTaskOpen}>
          <DialogContent className="max-h-[88vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {manualParentTaskId
                  ? (metaById[manualParentTaskId]?.depth ?? 0) === 1
                    ? 'Add Sub-subtask (Level 2)'
                    : 'Add Subtask (Level 1)'
                  : 'Add Project Task'}
              </DialogTitle>
              <DialogDescription>
                {manualParentTaskId
                  ? `Adding under "${tasks.find((t) => t.id === manualParentTaskId)?.title ?? 'Parent'}". Maximum nesting is Level 2.`
                  : 'Create a Level 0 task or nest inside an existing Task or Subtask (up to Level 2).'}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleManualTaskSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="pt-parent">
                  Parent Task (optional · max Level 2)
                </label>
                <select
                  id="pt-parent"
                  value={manualParentTaskId ?? ''}
                  onChange={(e) => {
                    const nextParentId = e.target.value || null;
                    setManualParentTaskId(nextParentId);
                    setManualDependsOnIds((prev) =>
                      sanitizeProjectTaskDependencies({
                        parentTaskId: nextParentId,
                        candidateDepIds: prev,
                        tasks,
                      }),
                    );
                  }}
                  className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 text-sm"
                >
                  <option value="">None (Level 0 — Main Task)</option>
                  {sortedTasks
                    .filter((t) => (metaById[t.id]?.depth ?? 0) < 2)
                    .map((t) => {
                      const d = metaById[t.id]?.depth ?? 0;
                      return (
                        <option key={t.id} value={t.id}>
                          {d === 0 ? `[Task] ${t.title}` : `↳ [Subtask] ${t.title}`}
                        </option>
                      );
                    })}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="pt-title">
                  {manualParentTaskId ? 'Subtask title' : 'Task title'}
                </label>
                <Input
                  id="pt-title"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder={
                    manualParentTaskId
                      ? 'e.g. Section 1: Technical Scope'
                      : 'e.g. Assessor Report'
                  }
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="pt-desc">
                  Details (optional)
                </label>
                <Textarea
                  id="pt-desc"
                  rows={2}
                  value={manualDesc}
                  onChange={(e) => setManualDesc(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="pt-role">
                    Role tag
                  </label>
                  <Input
                    id="pt-role"
                    value={manualRoleTag}
                    onChange={(e) => setManualRoleTag(e.target.value)}
                    placeholder="e.g. UX Designer"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="pt-prio">
                    Priority
                  </label>
                  <select
                    id="pt-prio"
                    value={manualPriority}
                    onChange={(e) => setManualPriority(e.target.value as TaskPriority)}
                    className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="pt-due">
                    Day Limit / Due Date (optional)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[1, 3, 7].map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setManualDueDate(computeDueDateFromDays(days))}
                        className="rounded border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        +{days}d
                      </button>
                    ))}
                  </div>
                </div>
                <Input
                  id="pt-due"
                  type="date"
                  value={manualDueDate}
                  onChange={(e) => setManualDueDate(e.target.value)}
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Due dates and performers are set on standalone/leaf tasks; parents inherit them automatically from subtasks.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="pt-assign">
                  Assign to
                </label>
                <select
                  id="pt-assign"
                  value={manualAssigneeId}
                  onChange={(e) => setManualAssigneeId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 text-sm"
                >
                  <option value="">Unassigned</option>
                  {candidates.map((c) => (
                    <option key={c.memberId} value={c.memberId}>
                      {c.name} — {c.roleTitle} ({c.workloadPct}% {getWorkloadLabel(c.workloadStatus)})
                    </option>
                  ))}
                </select>
              </div>

              {eligibleAddDeps.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Depends on tasks (optional — unlocks after Admin accepts)
                  </p>
                  <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {eligibleAddDeps.map((dep) => (
                      <label
                        key={dep.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <input
                          type="checkbox"
                          checked={manualDependsOnIds.includes(dep.id)}
                          onChange={() => toggleManualDependency(dep.id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="truncate">{dep.title}</span>
                      </label>
                    ))}
                  </div>
                  {manualParentTaskId && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Parent/ancestor tasks are excluded to prevent circular loops.
                    </p>
                  )}
                </div>
              ) : (
                manualParentTaskId &&
                tasks.some((t) => t.status !== 'done') && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    No eligible prerequisite tasks here — parent/ancestor tasks cannot be selected as requirements to avoid circular loops.
                  </p>
                )
              )}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setAddTaskOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">Add Task</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Edit Task Dialog (Admin-only) */}
      {isAdmin && (
        <Dialog open={Boolean(editingTask)} onOpenChange={(o) => !o && setEditingTask(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit Task</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveTaskEdit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="edit-title">
                  Title
                </label>
                <Input
                  id="edit-title"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="edit-desc">
                  Description
                </label>
                <Textarea
                  id="edit-desc"
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="edit-prio">
                    Priority
                  </label>
                  <select
                    id="edit-prio"
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                    className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                {editingTask && metaById[editingTask.id]?.hasChildren ? (
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Due Date (Inherited)
                    </span>
                    <div
                      data-testid="edit-parent-due-readonly"
                      className="flex h-10 items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums"
                    >
                      {metaById[editingTask.id]?.effectiveDueDate
                        ? `${metaById[editingTask.id].effectiveDueDate} (latest subtask)`
                        : 'Inherited from subtasks'}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="edit-due">
                      Due Date
                    </label>
                    <Input
                      id="edit-due"
                      type="date"
                      value={editDueDate}
                      onChange={(e) => setEditDueDate(e.target.value)}
                    />
                  </div>
                )}
              </div>
              {editingTask && metaById[editingTask.id]?.hasChildren && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Performers inherited from subtasks:{' '}
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {metaById[editingTask.id].inheritedPerformerNames.length > 0
                      ? metaById[editingTask.id].inheritedPerformerNames.join(', ')
                      : 'Assign performers on subtasks'}
                  </span>
                </p>
              )}
              {editingTask && eligibleEditDeps.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Depends on tasks (optional)
                  </p>
                  <div className="max-h-28 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {eligibleEditDeps.map((dep) => (
                      <label
                        key={dep.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <input
                          type="checkbox"
                          checked={editDependsOnIds.includes(dep.id)}
                          onChange={() => toggleEditDependency(dep.id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="truncate">{dep.title}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Parent, child, and circular dependencies are excluded automatically.
                  </p>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditingTask(null)}>
                  Cancel
                </Button>
                <Button type="submit">Save Changes</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Confirm Delete Project Dialog */}
      <Dialog open={confirmDeleteProjectOpen} onOpenChange={setConfirmDeleteProjectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {project.name}?</DialogTitle>
            <DialogDescription>
              This permanently removes the project, all tasks, members, and team chat history.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmDeleteProjectOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleDeleteProject()}>
              Delete Project
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
