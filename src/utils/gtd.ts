import type { ProjectTask, TaskDepth, TaskPriority } from '../types/trackflow';

export const MAX_TASK_DEPTH: TaskDepth = 2;

export interface DueDateUrgency {
  label: string;
  tone: 'overdue' | 'soon' | 'normal';
  boost: number;
  daysRemaining: number;
}

export interface GtdTaskMeta {
  taskId: string;
  depth: TaskDepth;
  parentTaskId: string | null;
  parentChainTitles: string[];
  childrenCount: number;
  childrenDoneCount: number;
  incompleteChildrenCount: number;
  hasChildren: boolean;
  hasIncompleteChildren: boolean;
  completionPct: number;
  canHaveChildren: boolean;
  isBlocked: boolean;
  isReadyNextAction: boolean;
  blockingTaskIds: string[];
  blockingTaskTitles: string[];
  unblocksCount: number;
  gtdScore: number;
  dueInfo: DueDateUrgency | null;
  effectiveDueDate: string | null;
  inheritedPerformerNames: string[];
}

export interface ParentAutoStatusPatch {
  taskId: string;
  nextStatus: 'todo' | 'done';
}

export interface ParentRollupPatch {
  taskId: string;
  nextStatus: 'todo' | 'done';
  nextDueDate: string | null;
  clearAssignee: boolean;
}

export function normalizeIsoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  return match ? match[1] : null;
}

export function calculateCompletionPct(doneCount: number, totalCount: number): number {
  if (totalCount <= 0 || doneCount <= 0) return 0;
  if (doneCount >= totalCount) return 100;
  return Math.floor((doneCount * 10000) / totalCount) / 100;
}

export function formatCompletionPctLabel(doneCount: number, totalCount: number): string {
  return `${calculateCompletionPct(doneCount, totalCount)}%`;
}

export function computeParentAutoRollups(
  tasksAfterLeafChange: Array<
    Pick<
      ProjectTask,
      | 'id'
      | 'parentTaskId'
      | 'depth'
      | 'status'
      | 'dueDate'
      | 'assigneeMemberId'
      | 'assigneeName'
      | 'assigneeLinkedUserId'
    >
  >,
): ParentRollupPatch[] {
  const taskById = new Map(tasksAfterLeafChange.map((t) => [t.id, t]));
  const childrenByParent = new Map<string, typeof tasksAfterLeafChange>();
  const statusById = new Map<string, ProjectTask['status']>();
  const dueById = new Map<string, string | null>();

  for (const t of tasksAfterLeafChange) {
    statusById.set(t.id, t.status);
    dueById.set(t.id, normalizeIsoDate(t.dueDate));
    const pid = t.parentTaskId ?? null;
    if (pid && pid !== t.id && taskById.has(pid)) {
      const list = childrenByParent.get(pid) ?? [];
      list.push(t);
      childrenByParent.set(pid, list);
    }
  }

  // Evaluate deepest parents first (depth 2 -> 1 -> 0) so L2 rolls into L1 then L0 in one pass
  const parentNodes = tasksAfterLeafChange
    .filter((t) => (childrenByParent.get(t.id)?.length ?? 0) > 0)
    .sort((a, b) => getTaskDepth(b, taskById) - getTaskDepth(a, taskById));

  const patches: ParentRollupPatch[] = [];
  for (const parent of parentNodes) {
    const children = childrenByParent.get(parent.id) ?? [];
    if (children.length === 0) continue;

    const allChildrenDone = children.every((c) => statusById.get(c.id) === 'done');
    const expectedStatus: 'todo' | 'done' = allChildrenDone ? 'done' : 'todo';
    const currentStatus = statusById.get(parent.id);

    const childDates = children
      .map((c) => dueById.get(c.id))
      .filter((d): d is string => Boolean(d))
      .sort();
    const expectedDueDate = childDates.length > 0 ? childDates[childDates.length - 1] : null;
    const currentDueDate = dueById.get(parent.id) ?? null;

    const clearAssignee = Boolean(
      parent.assigneeMemberId || parent.assigneeName || parent.assigneeLinkedUserId,
    );

    statusById.set(parent.id, expectedStatus);
    dueById.set(parent.id, expectedDueDate);

    if (
      currentStatus !== expectedStatus ||
      currentDueDate !== expectedDueDate ||
      clearAssignee
    ) {
      patches.push({
        taskId: parent.id,
        nextStatus: expectedStatus,
        nextDueDate: expectedDueDate,
        clearAssignee,
      });
    }
  }

  return patches;
}

export function computeParentAutoStatusUpdates(
  tasksAfterLeafChange: Array<Pick<ProjectTask, 'id' | 'parentTaskId' | 'depth' | 'status'>>,
): ParentAutoStatusPatch[] {
  const statusById = new Map(tasksAfterLeafChange.map((t) => [t.id, t.status]));
  return computeParentAutoRollups(
    tasksAfterLeafChange.map((t) => ({
      ...t,
      dueDate: null,
      assigneeMemberId: null,
      assigneeName: null,
      assigneeLinkedUserId: null,
    })),
  )
    .filter((p) => statusById.get(p.taskId) !== p.nextStatus)
    .map((p) => ({ taskId: p.taskId, nextStatus: p.nextStatus }));
}

const PRIORITY_GTD_SCORE: Record<TaskPriority, number> = {
  high: 300,
  medium: 200,
  low: 100,
};

export function normalizeTaskDepth(rawDepth: unknown, hasParent: boolean): TaskDepth {
  if (!hasParent) return 0;
  if (rawDepth === 2) return 2;
  return 1;
}

export function getTaskDepth(
  task: Pick<ProjectTask, 'depth' | 'parentTaskId'>,
  taskById?: Map<string, Pick<ProjectTask, 'id' | 'depth' | 'parentTaskId'>>,
  visited = new Set<string>(),
): TaskDepth {
  const parentId = task.parentTaskId ?? null;
  if (!parentId) return 0;
  if (task.depth === 1 || task.depth === 2) return task.depth;
  if (taskById && taskById.has(parentId) && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = taskById.get(parentId)!;
    const parentDepth = getTaskDepth(parent, taskById, visited);
    return (parentDepth >= 1 ? 2 : 1) as TaskDepth;
  }
  return 1;
}

export function canAddChildTask(
  task: Pick<ProjectTask, 'depth' | 'parentTaskId'>,
  taskById?: Map<string, Pick<ProjectTask, 'id' | 'depth' | 'parentTaskId'>>,
): boolean {
  return getTaskDepth(task, taskById) < MAX_TASK_DEPTH;
}

export function getChildLevelLabel(parentDepth: TaskDepth): 'Subtask' | 'Sub-subtask' | null {
  if (parentDepth === 0) return 'Subtask';
  if (parentDepth === 1) return 'Sub-subtask';
  return null;
}

export function collectDescendantTaskIds(
  rootId: string,
  tasks: Array<Pick<ProjectTask, 'id' | 'parentTaskId'>>,
): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const t of tasks) {
    if (!t.parentTaskId) continue;
    const list = childrenMap.get(t.parentTaskId) ?? [];
    list.push(t.id);
    childrenMap.set(t.parentTaskId, list);
  }
  const result: string[] = [];
  const visited = new Set<string>([rootId]);
  const queue = [...(childrenMap.get(rootId) ?? [])];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    result.push(curr);
    for (const nextId of childrenMap.get(curr) ?? []) {
      if (!visited.has(nextId)) queue.push(nextId);
    }
  }
  return result;
}

export function collectAncestorTaskIds(
  parentTaskId: string | null | undefined,
  tasks: Array<Pick<ProjectTask, 'id' | 'parentTaskId'>>,
): string[] {
  if (!parentTaskId) return [];
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const ancestors: string[] = [];
  const visited = new Set<string>();
  let curr: string | null | undefined = parentTaskId;
  while (curr && !visited.has(curr) && taskById.has(curr)) {
    visited.add(curr);
    ancestors.push(curr);
    curr = taskById.get(curr)?.parentTaskId ?? null;
  }
  return ancestors;
}

export function getForbiddenDependencyTaskIds(options: {
  taskId?: string | null;
  parentTaskId?: string | null;
  tasks: Array<Pick<ProjectTask, 'id' | 'parentTaskId' | 'dependsOnTaskIds'>>;
}): Set<string> {
  const { taskId = null, tasks } = options;
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const effectiveParentId =
    options.parentTaskId !== undefined
      ? options.parentTaskId
      : taskId
      ? taskById.get(taskId)?.parentTaskId ?? null
      : null;

  const forbidden = new Set<string>();
  if (taskId) {
    forbidden.add(taskId);
    for (const descId of collectDescendantTaskIds(taskId, tasks)) {
      forbidden.add(descId);
    }
  }
  for (const ancId of collectAncestorTaskIds(effectiveParentId, tasks)) {
    forbidden.add(ancId);
  }

  // Build effective "waits-on" graph: node -> prerequisites AND parent -> children.
  // Any candidate that already reaches the target (or its parent when creating a new child)
  // would form a circular dependency loop if selected as a prerequisite.
  const waitsOn = new Map<string, string[]>();
  const addEdge = (from: string, to: string) => {
    const list = waitsOn.get(from) ?? [];
    list.push(to);
    waitsOn.set(from, list);
  };

  for (const t of tasks) {
    if (t.parentTaskId && t.parentTaskId !== t.id && taskById.has(t.parentTaskId)) {
      addEdge(t.parentTaskId, t.id);
    }
    for (const depId of t.dependsOnTaskIds ?? []) {
      if (depId !== t.id && taskById.has(depId)) {
        addEdge(t.id, depId);
      }
    }
  }

  const targetReachId = taskId ?? (effectiveParentId && taskById.has(effectiveParentId) ? effectiveParentId : null);
  if (targetReachId) {
    // Reverse graph traversal from targetReachId finds all nodes that wait on targetReachId
    const reverseWaits = new Map<string, string[]>();
    for (const [from, tos] of waitsOn.entries()) {
      for (const to of tos) {
        const list = reverseWaits.get(to) ?? [];
        list.push(from);
        reverseWaits.set(to, list);
      }
    }
    const queue = [targetReachId];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (visited.has(curr)) continue;
      visited.add(curr);
      forbidden.add(curr);
      for (const prev of reverseWaits.get(curr) ?? []) {
        if (!visited.has(prev)) queue.push(prev);
      }
    }
  }

  return forbidden;
}

export function sanitizeProjectTaskDependencies(options: {
  taskId?: string | null;
  parentTaskId?: string | null;
  candidateDepIds: string[];
  tasks: Array<Pick<ProjectTask, 'id' | 'parentTaskId' | 'dependsOnTaskIds'>>;
}): string[] {
  const validTaskIds = new Set(options.tasks.map((t) => t.id));
  const forbidden = getForbiddenDependencyTaskIds(options);
  const result: string[] = [];
  for (const rawId of options.candidateDepIds) {
    const id = rawId?.trim();
    if (!id || !validTaskIds.has(id) || forbidden.has(id) || result.includes(id)) continue;
    result.push(id);
    if (result.length >= 10) break;
  }
  return result;
}

export function computeDueDateFromDays(daysFromNow: number, baseDate = new Date()): string {
  const safeDays = Math.max(0, Math.min(365, Math.round(daysFromNow)));
  const d = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + safeDays);
  return d.toISOString().slice(0, 10);
}

export function getDueDateUrgency(
  dueDate: string | null | undefined,
  now = new Date(),
): DueDateUrgency | null {
  if (!dueDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dueDate.trim());
  if (!match) return null;

  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      label: `Overdue ${Math.abs(diffDays)}d`,
      tone: 'overdue',
      boost: 120,
      daysRemaining: diffDays,
    };
  }
  if (diffDays === 0) {
    return {
      label: 'Due today',
      tone: 'soon',
      boost: 95,
      daysRemaining: 0,
    };
  }
  if (diffDays === 1) {
    return {
      label: 'Due tomorrow',
      tone: 'soon',
      boost: 75,
      daysRemaining: 1,
    };
  }
  if (diffDays <= 3) {
    return {
      label: `${diffDays}d left`,
      tone: 'normal',
      boost: 40,
      daysRemaining: diffDays,
    };
  }
  return {
    label: `Due ${match[0]}`,
    tone: 'normal',
    boost: 0,
    daysRemaining: diffDays,
  };
}

export function analyzeProjectTasksGTD(
  tasks: ProjectTask[],
  options: {
    now?: Date;
    viewerUserId?: string | null;
    viewerIsAdmin?: boolean;
  } = {},
): {
  sortedTasks: ProjectTask[];
  metaById: Record<string, GtdTaskMeta>;
} {
  const now = options.now ?? new Date();
  const viewerIsAdmin = Boolean(options.viewerIsAdmin);
  const viewerUserId = options.viewerUserId ?? null;

  const taskById = new Map<string, ProjectTask>();
  for (const t of tasks) {
    taskById.set(t.id, t);
  }

  // Group direct children under valid parents (cycle-safe)
  const childrenByParent = new Map<string, ProjectTask[]>();
  const validParentById = new Map<string, string | null>();
  for (const t of tasks) {
    const pid = t.parentTaskId && t.parentTaskId !== t.id && taskById.has(t.parentTaskId) ? t.parentTaskId : null;
    validParentById.set(t.id, pid);
    if (pid) {
      const list = childrenByParent.get(pid) ?? [];
      list.push(t);
      childrenByParent.set(pid, list);
    }
  }

  const getParentChainTitles = (taskId: string): string[] => {
    const chain: string[] = [];
    const seen = new Set<string>([taskId]);
    let currParentId = validParentById.get(taskId) ?? null;
    while (currParentId && !seen.has(currParentId) && chain.length < MAX_TASK_DEPTH) {
      seen.add(currParentId);
      const parent = taskById.get(currParentId);
      if (!parent) break;
      chain.unshift(parent.title);
      currParentId = validParentById.get(currParentId) ?? null;
    }
    return chain;
  };

  const ancestorSetById = new Map<string, Set<string>>();
  for (const t of tasks) {
    ancestorSetById.set(t.id, new Set(collectAncestorTaskIds(validParentById.get(t.id) ?? null, tasks)));
  }

  // Build reverse dependency map (prerequisite -> dependent incomplete tasks)
  const directDependents = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.status === 'done') continue;
    const ancestors = ancestorSetById.get(t.id);
    for (const depId of t.dependsOnTaskIds ?? []) {
      if (depId === t.id || !taskById.has(depId) || ancestors?.has(depId)) continue;
      const list = directDependents.get(depId) ?? [];
      list.push(t.id);
      directDependents.set(depId, list);
    }
  }

  const countTransitiveUnblocked = (rootId: string): number => {
    const visited = new Set<string>();
    const queue = [...(directDependents.get(rootId) ?? [])];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === rootId || visited.has(curr)) continue;
      visited.add(curr);
      for (const nextId of directDependents.get(curr) ?? []) {
        if (!visited.has(nextId)) {
          queue.push(nextId);
        }
      }
    }
    return visited.size;
  };

  const effectiveDueCache = new Map<string, string | null>();
  const getEffectiveDueDate = (taskId: string, trail = new Set<string>()): string | null => {
    if (effectiveDueCache.has(taskId)) return effectiveDueCache.get(taskId) ?? null;
    const node = taskById.get(taskId);
    if (!node || trail.has(taskId)) return null;
    trail.add(taskId);
    const children = childrenByParent.get(taskId) ?? [];
    let resolved: string | null = null;
    if (children.length > 0) {
      const childDates = children
        .map((c) => getEffectiveDueDate(c.id, trail))
        .filter((d): d is string => Boolean(d))
        .sort();
      resolved = childDates.length > 0 ? childDates[childDates.length - 1] : null;
    } else {
      resolved = normalizeIsoDate(node.dueDate);
    }
    effectiveDueCache.set(taskId, resolved);
    return resolved;
  };

  const inheritedPerformersCache = new Map<string, string[]>();
  const getInheritedPerformerNames = (taskId: string, trail = new Set<string>()): string[] => {
    const cached = inheritedPerformersCache.get(taskId);
    if (cached) return cached;
    const node = taskById.get(taskId);
    if (!node || trail.has(taskId)) return [];
    trail.add(taskId);
    const children = childrenByParent.get(taskId) ?? [];
    let names: string[];
    if (children.length > 0) {
      const seen = new Set<string>();
      names = [];
      for (const child of children) {
        for (const name of getInheritedPerformerNames(child.id, trail)) {
          const key = name.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            names.push(name);
          }
        }
      }
    } else {
      const own = node.assigneeName?.trim();
      names = own ? [own] : [];
    }
    inheritedPerformersCache.set(taskId, names);
    return names;
  };

  const metaById: Record<string, GtdTaskMeta> = {};

  for (const t of tasks) {
    const parentTaskId = validParentById.get(t.id) ?? null;
    const depth = getTaskDepth({ depth: t.depth, parentTaskId }, taskById);
    const parentChainTitles = getParentChainTitles(t.id);
    const directChildren = childrenByParent.get(t.id) ?? [];
    const childrenCount = directChildren.length;
    const childrenDoneCount = directChildren.filter((c) => c.status === 'done').length;
    const incompleteChildrenCount = childrenCount - childrenDoneCount;
    const hasChildren = childrenCount > 0;
    const hasIncompleteChildren = incompleteChildrenCount > 0;
    const completionPct = hasChildren
      ? calculateCompletionPct(childrenDoneCount, childrenCount)
      : t.status === 'done'
      ? 100
      : 0;

    const ownAncestors = ancestorSetById.get(t.id);
    const blockingTasks = (t.dependsOnTaskIds ?? [])
      .map((depId) => taskById.get(depId))
      .filter(
        (dep): dep is ProjectTask =>
          Boolean(dep && dep.id !== t.id && !ownAncestors?.has(dep.id) && dep.status !== 'done'),
      );

    const isBlocked = t.status !== 'done' && (blockingTasks.length > 0 || hasIncompleteChildren);
    const isReadyNextAction = t.status === 'todo' && !isBlocked && !hasChildren;
    const unblocksCount = t.status !== 'done' ? countTransitiveUnblocked(t.id) : 0;
    const effectiveDueDate = getEffectiveDueDate(t.id);
    const inheritedPerformerNames = getInheritedPerformerNames(t.id);
    const dueInfo = t.status !== 'done' ? getDueDateUrgency(effectiveDueDate, now) : null;

    const basePriority = PRIORITY_GTD_SCORE[t.priority] ?? 200;
    const unblockBoost = Math.min(3, unblocksCount) * 60;
    const deadlineBoost = dueInfo?.boost ?? 0;
    const gtdScore = t.status === 'done' ? 0 : basePriority + unblockBoost + deadlineBoost;

    metaById[t.id] = {
      taskId: t.id,
      depth,
      parentTaskId,
      parentChainTitles,
      childrenCount,
      childrenDoneCount,
      incompleteChildrenCount,
      hasChildren,
      hasIncompleteChildren,
      completionPct,
      canHaveChildren: depth < MAX_TASK_DEPTH,
      isBlocked,
      isReadyNextAction,
      blockingTaskIds: blockingTasks.map((b) => b.id),
      blockingTaskTitles: blockingTasks.map((b) => b.title),
      unblocksCount,
      gtdScore,
      dueInfo,
      effectiveDueDate,
      inheritedPerformerNames,
    };
  }

  const getBucket = (t: ProjectTask): number => {
    if (t.status === 'done') return 3;
    const meta = metaById[t.id];
    if (viewerIsAdmin) {
      // Admin sees submitted work awaiting "I accepted it" first, then ready work, then blocked work
      if (t.status === 'submitted') return 0;
      return meta?.isBlocked ? 2 : 1;
    }
    // Members see ready Next Actions first, then their submitted items waiting on Admin, then waiting/blocked tasks
    if (t.status === 'todo' && !meta?.isBlocked) return 0;
    if (t.status === 'submitted') return 1;
    return 2;
  };

  // Compute effective subtree bucket & score so L0/L1 parent groups surface alongside their most urgent active child
  const subtreeStatsCache = new Map<string, { minBucket: number; maxScore: number }>();
  const getSubtreeStats = (taskId: string, trail = new Set<string>()): { minBucket: number; maxScore: number } => {
    const cached = subtreeStatsCache.get(taskId);
    if (cached) return cached;
    const node = taskById.get(taskId);
    if (!node || trail.has(taskId)) return { minBucket: 3, maxScore: 0 };
    trail.add(taskId);

    let minBucket = getBucket(node);
    let maxScore = metaById[taskId]?.gtdScore ?? 0;

    for (const child of childrenByParent.get(taskId) ?? []) {
      const childStats = getSubtreeStats(child.id, trail);
      if (childStats.minBucket < minBucket) minBucket = childStats.minBucket;
      if (childStats.maxScore > maxScore) maxScore = childStats.maxScore;
    }

    const res = { minBucket, maxScore };
    subtreeStatsCache.set(taskId, res);
    return res;
  };

  const compareSiblingSubtrees = (a: ProjectTask, b: ProjectTask): number => {
    const statsA = getSubtreeStats(a.id);
    const statsB = getSubtreeStats(b.id);
    if (statsA.minBucket !== statsB.minBucket) {
      return statsA.minBucket - statsB.minBucket;
    }

    if (statsA.maxScore !== statsB.maxScore) {
      return statsB.maxScore - statsA.maxScore;
    }

    // For normal members in Ready bucket, slight tie-break boost for tasks directly assigned to them
    if (!viewerIsAdmin && viewerUserId) {
      const aMine = a.assigneeLinkedUserId === viewerUserId ? 0 : 1;
      const bMine = b.assigneeLinkedUserId === viewerUserId ? 0 : 1;
      if (aMine !== bMine) return aMine - bMine;
    }

    return a.createdAt.localeCompare(b.createdAt);
  };

  const roots = tasks.filter((t) => !validParentById.get(t.id)).sort(compareSiblingSubtrees);
  const sortedTasks: ProjectTask[] = [];
  const emitted = new Set<string>();

  const emitPreorder = (node: ProjectTask) => {
    if (emitted.has(node.id)) return;
    emitted.add(node.id);
    sortedTasks.push(node);
    const children = [...(childrenByParent.get(node.id) ?? [])].sort(compareSiblingSubtrees);
    for (const child of children) {
      emitPreorder(child);
    }
  };

  for (const root of roots) {
    emitPreorder(root);
  }
  for (const t of tasks) {
    if (!emitted.has(t.id)) emitPreorder(t);
  }

  return { sortedTasks, metaById };
}

export function getNextActionForMember(
  sortedTasks: ProjectTask[],
  metaById: Record<string, GtdTaskMeta>,
  userId: string | null | undefined,
): ProjectTask | null {
  if (!userId) return null;
  const readyTasks = sortedTasks
    .filter((t) => metaById[t.id]?.isReadyNextAction)
    .sort((a, b) => (metaById[b.id]?.gtdScore ?? 0) - (metaById[a.id]?.gtdScore ?? 0));
  const direct = readyTasks.find((t) => t.assigneeLinkedUserId === userId);
  if (direct) return direct;
  return readyTasks.find((t) => !t.assigneeLinkedUserId) ?? null;
}
