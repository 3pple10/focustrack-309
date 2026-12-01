import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Clock,
  CornerDownRight,
  FolderKanban,
  MailCheck,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/Dialog';
import { Input, Textarea } from '../components/ui/Input';
import { cn } from '../components/ui/cn';
import { useTrackFlow } from '../context/TrackFlowContext';
import type { InitialProjectTaskDraft, TaskDepth, TaskPriority, WorkloadStatus } from '../types/trackflow';
import { getWorkloadLabel } from '../utils/workload';

function workloadColorClass(status: WorkloadStatus): string {
  if (status === 'free') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function makeTempId(): string {
  return `tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ProjectsPage() {
  const navigate = useNavigate();
  const {
    currentUser,
    projects,
    incomingProjectInvites,
    outgoingProjectInvites,
    projectMembersByProject,
    projectTasksByProject,
    networkWorkloads,
    createProject,
    deleteProject,
    acceptProjectInvite,
    declineProjectInvite,
    cancelProjectInvite,
  } = useTrackFlow();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>([]);
  const [initialTasks, setInitialTasks] = useState<InitialProjectTaskDraft[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const toggleMember = (personId: string) => {
    setSelectedPersonIds((prev) =>
      prev.includes(personId) ? prev.filter((id) => id !== personId) : [...prev, personId],
    );
  };

  const addDraftRow = (parentTempId: string | null, depth: TaskDepth) => {
    if (depth > 2) return;
    setInitialTasks((prev) => [
      ...prev,
      {
        tempId: makeTempId(),
        parentTempId,
        depth,
        title: '',
        description: '',
        priority: 'medium',
        dueDate: null,
      },
    ]);
  };

  const updateDraftRow = (
    tempId: string,
    patch: Partial<Pick<InitialProjectTaskDraft, 'title' | 'priority' | 'dueDate'>>,
  ) => {
    setInitialTasks((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, ...patch } : item)),
    );
  };

  const removeDraftRowCascade = (targetTempId: string) => {
    setInitialTasks((prev) => {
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

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    // Keep only valid non-empty tasks whose parent chain (if any) is also non-empty
    const validIds = new Set<string>();
    const l0Valid = initialTasks.filter((t) => t.depth === 0 && t.title.trim().length > 0);
    l0Valid.forEach((t) => validIds.add(t.tempId));
    const l1Valid = initialTasks.filter(
      (t) => t.depth === 1 && t.title.trim().length > 0 && t.parentTempId && validIds.has(t.parentTempId),
    );
    l1Valid.forEach((t) => validIds.add(t.tempId));
    const l2Valid = initialTasks.filter(
      (t) => t.depth === 2 && t.title.trim().length > 0 && t.parentTempId && validIds.has(t.parentTempId),
    );
    const cleanedInitialTasks = [...l0Valid, ...l1Valid, ...l2Valid];

    setIsCreating(true);
    try {
      const newId = await createProject({
        name: name.trim(),
        description: description.trim(),
        initialNetworkMemberIds: selectedPersonIds,
        initialTasks: cleanedInitialTasks,
      });
      if (newId) {
        toast.success(
          selectedPersonIds.length > 0
            ? `Project created. Sent ${selectedPersonIds.length} invitation${selectedPersonIds.length === 1 ? '' : 's'}.`
            : 'Project created. You are the Admin.',
        );
        setName('');
        setDescription('');
        setSelectedPersonIds([]);
        setInitialTasks([]);
        setCreateOpen(false);
        navigate(`/projects/${newId}`);
      }
    } catch {
      toast.error('Failed to create project.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return;
    await deleteProject(deleteTargetId);
    toast.success('Project deleted.');
    setDeleteTargetId(null);
  };

  const rootDrafts = initialTasks.filter((t) => t.depth === 0 && !t.parentTempId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            My Projects
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Create collaborative workspaces, invite teammates, and accept incoming project offers.
          </p>
        </div>

        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Project
        </Button>
      </div>

      {/* Incoming Project Invitations */}
      {incomingProjectInvites.length > 0 && (
        <Card className="border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/40 dark:bg-indigo-950/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MailCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Project Invitations ({incomingProjectInvites.length})
            </CardTitle>
            <CardDescription>
              Accept an invitation to join the project workspace immediately as a team member.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {incomingProjectInvites.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {invite.projectName}
                    </p>
                    <span className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">
                      Invited by {invite.adminName}
                    </span>
                  </div>
                  {invite.projectDescription && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {invite.projectDescription}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void acceptProjectInvite(invite.id)}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Accept & Join
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void declineProjectInvite(invite.id)}
                  >
                    <X className="h-3.5 w-3.5" />
                    Decline
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Outgoing Pending Project Invitations */}
      {outgoingProjectInvites.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              Pending Project Invitations Sent ({outgoingProjectInvites.length})
            </CardTitle>
            <CardDescription>
              Waiting for invited teammates to accept before they appear as project members.
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 dark:divide-slate-800">
            {outgoingProjectInvites.map((invite) => (
              <div
                key={invite.id}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {invite.inviteeName} · <span className="text-slate-500 dark:text-slate-400">{invite.projectName}</span>
                  </p>
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Pending acceptance · {invite.inviteeRoleTitle}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void cancelProjectInvite(invite.id)}
                >
                  Cancel
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {projects.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <FolderKanban className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No projects yet
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Start a collaborative project and let TrackFlow AI assign tasks to lower-workload teammates.
            </p>
            <Button type="button" className="mt-4" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create First Project
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {projects.map((project) => {
            const members = projectMembersByProject[project.id] ?? [];
            const tasks = projectTasksByProject[project.id] ?? [];
            const doneTasks = tasks.filter((t) => t.status === 'done').length;
            const isAdmin = currentUser?.id === project.adminId;

            return (
              <Card
                key={project.id}
                className="flex flex-col justify-between transition-colors hover:border-slate-300 dark:hover:border-slate-700"
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="truncate">{project.name}</CardTitle>
                      <CardDescription className="mt-1 line-clamp-2">
                        {project.description || 'Collaborative TrackFlow workspace'}
                      </CardDescription>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        aria-label={`Delete ${project.name}`}
                        onClick={() => setDeleteTargetId(project.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      {isAdmin ? 'You are Admin' : `Admin: ${project.adminName}`}
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Users className="h-3.5 w-3.5" />
                      {members.length} members
                    </span>
                    <span className="tabular-nums">
                      {doneTasks}/{tasks.length} tasks done
                    </span>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full justify-between"
                    onClick={() => navigate(`/projects/${project.id}`)}
                  >
                    <span>Open Project</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Project Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Collaborative Project</DialogTitle>
            <DialogDescription>
              You will be the project Admin. Invite teammates from your Network and optionally structure tasks up to Level 2 (Task → Subtask → Sub-subtask).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateProject} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="project-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Project Name
              </label>
              <Input
                id="project-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Assessor Report Portal"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="project-desc" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Description (optional)
              </label>
              <Textarea
                id="project-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What are you building together?"
              />
            </div>

            {/* Optional 0 -> 1 -> 2 Initial Task Structure */}
            <div className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-950/40">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Initial Tasks &amp; Subtasks (optional · Level 0 to 2)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Build Task (L0) → Subtask (L1) → Sub-subtask (L2). No deeper levels beyond L2.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => addDraftRow(null, 0)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Task
                </Button>
              </div>

              {rootDrafts.length > 0 && (
                <div className="space-y-2.5">
                  {rootDrafts.map((root, rootIdx) => {
                    const level1Kids = initialTasks.filter(
                      (t) => t.depth === 1 && t.parentTempId === root.tempId,
                    );
                    return (
                      <div
                        key={root.tempId}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                            Task {rootIdx + 1}
                          </span>
                          <Input
                            value={root.title}
                            onChange={(e) => updateDraftRow(root.tempId, { title: e.target.value })}
                            placeholder="Main task title (e.g. Assessor Report)"
                            aria-label={`Level 0 task ${rootIdx + 1} title`}
                            className="h-8 text-xs flex-1 min-w-[160px]"
                          />
                          <select
                            aria-label={`Level 0 task ${rootIdx + 1} priority`}
                            value={root.priority}
                            onChange={(e) =>
                              updateDraftRow(root.tempId, { priority: e.target.value as TaskPriority })
                            }
                            className="h-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs"
                          >
                            <option value="high">High</option>
                            <option value="medium">Medium</option>
                            <option value="low">Low</option>
                          </select>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => addDraftRow(root.tempId, 1)}
                            className="h-8 px-2 text-xs"
                          >
                            <Plus className="h-3 w-3" />
                            Subtask
                          </Button>
                          <button
                            type="button"
                            aria-label={`Remove task ${root.title || rootIdx + 1}`}
                            onClick={() => removeDraftRowCascade(root.tempId)}
                            className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Level 1 Subtasks */}
                        {level1Kids.length > 0 && (
                          <div className="ml-4 border-l-2 border-indigo-200 dark:border-indigo-900/60 pl-3 space-y-2">
                            {level1Kids.map((sub, subIdx) => {
                              const level2Kids = initialTasks.filter(
                                (t) => t.depth === 2 && t.parentTempId === sub.tempId,
                              );
                              return (
                                <div key={sub.tempId} className="space-y-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <CornerDownRight className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                                      Subtask
                                    </span>
                                    <Input
                                      value={sub.title}
                                      onChange={(e) =>
                                        updateDraftRow(sub.tempId, { title: e.target.value })
                                      }
                                      placeholder="Subtask title (e.g. Description)"
                                      aria-label={`Level 1 subtask ${subIdx + 1} title`}
                                      className="h-8 text-xs flex-1 min-w-[140px]"
                                    />
                                    <select
                                      aria-label={`Level 1 subtask ${subIdx + 1} priority`}
                                      value={sub.priority}
                                      onChange={(e) =>
                                        updateDraftRow(sub.tempId, {
                                          priority: e.target.value as TaskPriority,
                                        })
                                      }
                                      className="h-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-xs"
                                    >
                                      <option value="high">High</option>
                                      <option value="medium">Medium</option>
                                      <option value="low">Low</option>
                                    </select>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => addDraftRow(sub.tempId, 2)}
                                      className="h-8 px-2 text-xs"
                                    >
                                      <Plus className="h-3 w-3" />
                                      Sub-subtask
                                    </Button>
                                    <button
                                      type="button"
                                      aria-label={`Remove subtask ${sub.title || subIdx + 1}`}
                                      onClick={() => removeDraftRowCascade(sub.tempId)}
                                      className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  {/* Level 2 Sub-subtasks (Strict Max Depth: NO add child button) */}
                                  {level2Kids.length > 0 && (
                                    <div className="ml-5 border-l-2 border-slate-200 dark:border-slate-700 pl-3 space-y-1.5">
                                      {level2Kids.map((sub2, sub2Idx) => (
                                        <div key={sub2.tempId} className="flex flex-wrap items-center gap-2">
                                          <CornerDownRight className="h-3 w-3 text-slate-400 shrink-0" />
                                          <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                            Sub-subtask
                                          </span>
                                          <Input
                                            value={sub2.title}
                                            onChange={(e) =>
                                              updateDraftRow(sub2.tempId, { title: e.target.value })
                                            }
                                            placeholder="Sub-subtask title (e.g. Section 1)"
                                            aria-label={`Level 2 sub-subtask ${sub2Idx + 1} title`}
                                            className="h-8 text-xs flex-1 min-w-[140px]"
                                          />
                                          <select
                                            aria-label={`Level 2 sub-subtask ${sub2Idx + 1} priority`}
                                            value={sub2.priority}
                                            onChange={(e) =>
                                              updateDraftRow(sub2.tempId, {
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
                                            onClick={() => removeDraftRowCascade(sub2.tempId)}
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
                    );
                  })}
                </div>
              )}
            </div>

            {networkWorkloads.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Send Invitations from Network ({selectedPersonIds.length} selected)
                </p>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {networkWorkloads.map((person) => {
                    const checked = selectedPersonIds.includes(person.personId);
                    return (
                      <label
                        key={person.personId}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMember(person.personId)}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {person.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {person.roleLabel}
                            </p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'text-xs font-semibold tabular-nums shrink-0',
                            workloadColorClass(person.workloadStatus),
                          )}
                        >
                          {person.workloadPct}% {getWorkloadLabel(person.workloadStatus)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating || !name.trim()}>
                {isCreating ? 'Creating…' : 'Create Project'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Project Dialog */}
      <Dialog open={Boolean(deleteTargetId)} onOpenChange={(o) => !o && setDeleteTargetId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Project?</DialogTitle>
            <DialogDescription>
              This permanently removes the project, its tasks, members, and team chat messages.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTargetId(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleConfirmDelete()}>
              Delete Project
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
