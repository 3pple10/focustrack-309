import type { PersonalTask, PersonalTaskStatus, TaskDepth } from '../types/trackflow';
import { calculateCompletionPct, MAX_TASK_DEPTH } from './gtd';
import { sortPersonalTasksForDisplay } from './workload';

export interface PersonalTaskMeta {
  taskId: string;
  depth: TaskDepth;
  parentTaskId: string | null;
  childrenCount: number;
  childrenDoneCount: number;
  incompleteChildrenCount: number;
  hasChildren: boolean;
  hasIncompleteChildren: boolean;
  completionPct: number;
  canHaveChildren: boolean;
}

export interface PersonalParentAutoUpdate {
  taskId: string;
  nextStatus: PersonalTaskStatus;
}

export function getPersonalTaskDepth(
  task: Pick<PersonalTask, 'depth' | 'parentTaskId'>,
  taskById?: Map<string, Pick<PersonalTask, 'id' | 'depth' | 'parentTaskId'>>,
  visited = new Set<string>(),
): TaskDepth {
  const parentId = task.parentTaskId ?? null;
  if (!parentId) return 0;
  if (task.depth === 1 || task.depth === 2) return task.depth;
  if (taskById && taskById.has(parentId) && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = taskById.get(parentId)!;
    const parentDepth = getPersonalTaskDepth(parent, taskById, visited);
    return (parentDepth >= 1 ? 2 : 1) as TaskDepth;
  }
  return 1;
}

export function canAddPersonalChildTask(
  task: Pick<PersonalTask, 'depth' | 'parentTaskId'>,
  taskById?: Map<string, Pick<PersonalTask, 'id' | 'depth' | 'parentTaskId'>>,
): boolean {
  return getPersonalTaskDepth(task, taskById) < MAX_TASK_DEPTH;
}

export function getPersonalChildLevelLabel(parentDepth: TaskDepth): 'Subtask' | 'Sub-subtask' | null {
  if (parentDepth === 0) return 'Subtask';
  if (parentDepth === 1) return 'Sub-subtask';
  return null;
}

export function collectPersonalDescendantIds(
  rootId: string,
  tasks: Array<Pick<PersonalTask, 'id' | 'parentTaskId'>>,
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

export function computePersonalParentAutoUpdates(
  tasksAfterChange: Array<Pick<PersonalTask, 'id' | 'parentTaskId' | 'depth' | 'status'>>,
): PersonalParentAutoUpdate[] {
  const taskById = new Map(tasksAfterChange.map((t) => [t.id, t]));
  const childrenByParent = new Map<string, typeof tasksAfterChange>();
  const statusById = new Map<string, PersonalTaskStatus>();

  for (const t of tasksAfterChange) {
    statusById.set(t.id, t.status);
    const pid = t.parentTaskId ?? null;
    if (pid && pid !== t.id && taskById.has(pid)) {
      const list = childrenByParent.get(pid) ?? [];
      list.push(t);
      childrenByParent.set(pid, list);
    }
  }

  // Bottom-up pass: evaluate L1 parents before L0 roots so L2 -> L1 -> L0 settles in one pass
  const parentNodes = tasksAfterChange
    .filter((t) => (childrenByParent.get(t.id)?.length ?? 0) > 0)
    .sort((a, b) => getPersonalTaskDepth(b, taskById) - getPersonalTaskDepth(a, taskById));

  const updates: PersonalParentAutoUpdate[] = [];
  for (const parent of parentNodes) {
    const children = childrenByParent.get(parent.id) ?? [];
    if (children.length === 0) continue;

    const allDone = children.every((c) => statusById.get(c.id) === 'done');
    const expectedStatus: PersonalTaskStatus = allDone ? 'done' : 'active';
    const currentStatus = statusById.get(parent.id);

    statusById.set(parent.id, expectedStatus);
    if (currentStatus !== expectedStatus) {
      updates.push({ taskId: parent.id, nextStatus: expectedStatus });
    }
  }

  return updates;
}

export function organizePersonalTasksHierarchy(tasks: PersonalTask[]): {
  sortedTasks: PersonalTask[];
  metaById: Record<string, PersonalTaskMeta>;
} {
  const taskById = new Map<string, PersonalTask>();
  for (const t of tasks) {
    taskById.set(t.id, t);
  }

  const validParentById = new Map<string, string | null>();
  const childrenByParent = new Map<string, PersonalTask[]>();
  for (const t of tasks) {
    const pid = t.parentTaskId && t.parentTaskId !== t.id && taskById.has(t.parentTaskId) ? t.parentTaskId : null;
    validParentById.set(t.id, pid);
    if (pid) {
      const list = childrenByParent.get(pid) ?? [];
      list.push(t);
      childrenByParent.set(pid, list);
    }
  }

  const metaById: Record<string, PersonalTaskMeta> = {};
  for (const t of tasks) {
    const parentTaskId = validParentById.get(t.id) ?? null;
    const depth = getPersonalTaskDepth({ depth: t.depth, parentTaskId }, taskById);
    const children = childrenByParent.get(t.id) ?? [];
    const childrenCount = children.length;
    const childrenDoneCount = children.filter((c) => c.status === 'done').length;
    const incompleteChildrenCount = childrenCount - childrenDoneCount;
    const hasChildren = childrenCount > 0;

    metaById[t.id] = {
      taskId: t.id,
      depth,
      parentTaskId,
      childrenCount,
      childrenDoneCount,
      incompleteChildrenCount,
      hasChildren,
      hasIncompleteChildren: incompleteChildrenCount > 0,
      completionPct: hasChildren
        ? calculateCompletionPct(childrenDoneCount, childrenCount)
        : t.status === 'done'
        ? 100
        : 0,
      canHaveChildren: depth < MAX_TASK_DEPTH,
    };
  }

  const roots = sortPersonalTasksForDisplay(tasks.filter((t) => !validParentById.get(t.id)));
  const sortedTasks: PersonalTask[] = [];
  const emitted = new Set<string>();

  const emitPreorder = (node: PersonalTask) => {
    if (emitted.has(node.id)) return;
    emitted.add(node.id);
    sortedTasks.push(node);
    const children = sortPersonalTasksForDisplay(childrenByParent.get(node.id) ?? []);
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
