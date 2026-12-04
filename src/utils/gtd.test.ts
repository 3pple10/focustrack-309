import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectTask } from '../types/trackflow';
import {
  analyzeProjectTasksGTD,
  calculateCompletionPct,
  canAddChildTask,
  collectAncestorTaskIds,
  collectDescendantTaskIds,
  computeDueDateFromDays,
  computeParentAutoRollups,
  computeParentAutoStatusUpdates,
  formatCompletionPctLabel,
  getChildLevelLabel,
  getDueDateUrgency,
  getForbiddenDependencyTaskIds,
  getNextActionForMember,
  getTaskDepth,
  sanitizeProjectTaskDependencies,
} from './gtd';

function makeTask(overrides: Partial<ProjectTask> & { id: string; title: string }): ProjectTask {
  return {
    projectId: 'proj_1',
    adminId: 'admin_1',
    memberIds: ['admin_1', 'user_1'],
    description: '',
    priority: 'medium',
    status: 'todo',
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
    ...overrides,
  };
}

test('analyzeProjectTasksGTD places unblocked ready tasks above dependent tasks and balances unblocking vs higher priority', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  const tasks: ProjectTask[] = [
    // Low priority but unblocks 2 other tasks (200? Wait: 100 + 2*60 = 220)
    makeTask({
      id: 't_blocker_low',
      title: 'Setup shared design tokens',
      priority: 'low',
      createdAt: '2026-11-29T01:00:00Z',
    }),
    // High priority task with no dependency (300) -> still beats low-priority blocker (220)!
    makeTask({
      id: 't_urgent_high',
      title: 'Fix critical production auth bug',
      priority: 'high',
      createdAt: '2026-11-29T02:00:00Z',
    }),
    // Dependent task blocked until t_blocker_low is accepted ('done')
    makeTask({
      id: 't_dependent_1',
      title: 'Build onboarding screens',
      priority: 'high',
      dependsOnTaskIds: ['t_blocker_low'],
      createdAt: '2026-11-29T03:00:00Z',
    }),
    makeTask({
      id: 't_dependent_2',
      title: 'QA visual check',
      priority: 'medium',
      dependsOnTaskIds: ['t_dependent_1'],
      createdAt: '2026-11-29T04:00:00Z',
    }),
  ];

  const { sortedTasks, metaById } = analyzeProjectTasksGTD(tasks, {
    now,
    viewerUserId: 'user_1',
    viewerIsAdmin: false,
  });

  // High-priority ready task beats low-priority blocker, blocker beats blocked dependent tasks
  assert.deepEqual(
    sortedTasks.map((t) => t.id),
    ['t_urgent_high', 't_blocker_low', 't_dependent_1', 't_dependent_2'],
  );
  assert.equal(metaById.t_urgent_high.isBlocked, false);
  assert.equal(metaById.t_blocker_low.unblocksCount, 2);
  assert.equal(metaById.t_dependent_1.isBlocked, true);
  assert.deepEqual(metaById.t_dependent_1.blockingTaskTitles, ['Setup shared design tokens']);
});

test('dependent tasks stay blocked while prerequisite is submitted and unlock once Admin accepts it as done', () => {
  const prereqSubmitted = makeTask({ id: 't1', title: 'Schema', status: 'submitted' });
  const followUp = makeTask({
    id: 't2',
    title: 'Connect UI',
    dependsOnTaskIds: ['t1'],
    assigneeLinkedUserId: 'user_1',
  });

  const beforeAccept = analyzeProjectTasksGTD([prereqSubmitted, followUp], {
    viewerUserId: 'user_1',
    viewerIsAdmin: false,
  });
  assert.equal(beforeAccept.metaById.t2.isBlocked, true);
  assert.equal(getNextActionForMember(beforeAccept.sortedTasks, beforeAccept.metaById, 'user_1'), null);

  const prereqAccepted = { ...prereqSubmitted, status: 'done' as const };
  const afterAccept = analyzeProjectTasksGTD([prereqAccepted, followUp], {
    viewerUserId: 'user_1',
    viewerIsAdmin: false,
  });
  assert.equal(afterAccept.metaById.t2.isBlocked, false);
  assert.equal(afterAccept.metaById.t2.isReadyNextAction, true);
  assert.equal(
    getNextActionForMember(afterAccept.sortedTasks, afterAccept.metaById, 'user_1')?.id,
    't2',
  );
});

test('Admin sees submitted tasks awaiting acceptance first in GTD order', () => {
  const tasks: ProjectTask[] = [
    makeTask({ id: 't_ready', title: 'Write docs', priority: 'high', status: 'todo' }),
    makeTask({ id: 't_sub', title: 'Review wireframe', priority: 'low', status: 'submitted' }),
    makeTask({ id: 't_done', title: 'Init repo', priority: 'high', status: 'done' }),
  ];

  const { sortedTasks } = analyzeProjectTasksGTD(tasks, {
    viewerUserId: 'admin_1',
    viewerIsAdmin: true,
  });

  assert.deepEqual(
    sortedTasks.map((t) => t.id),
    ['t_sub', 't_ready', 't_done'],
  );
});

test('computeDueDateFromDays and getDueDateUrgency compute day limits accurately', () => {
  const base = new Date('2026-11-29T12:00:00Z');
  assert.equal(computeDueDateFromDays(3, base), '2026-12-02');
  assert.equal(getDueDateUrgency('2026-11-28', base)?.tone, 'overdue');
  assert.equal(getDueDateUrgency('2026-11-29', base)?.label, 'Due today');
  assert.equal(getDueDateUrgency('2026-11-30', base)?.label, 'Due tomorrow');
  assert.equal(getDueDateUrgency('2026-12-02', base)?.label, '3d left');
});

test('0->1->2 subtask depth cap, hierarchical GTD grouping, bottom-up unblocking, and cascade descendants', () => {
  const root = makeTask({
    id: 'l0_report',
    title: 'Assessor Report',
    depth: 0,
    parentTaskId: null,
    priority: 'high',
    assigneeLinkedUserId: 'user_1',
  });
  const subTitle = makeTask({
    id: 'l1_title',
    title: 'Report Title',
    depth: 1,
    parentTaskId: 'l0_report',
    priority: 'medium',
    status: 'done',
    assigneeLinkedUserId: 'user_1',
  });
  const subDesc = makeTask({
    id: 'l1_desc',
    title: 'Description',
    depth: 1,
    parentTaskId: 'l0_report',
    priority: 'high',
    assigneeLinkedUserId: 'user_1',
  });
  const sec1 = makeTask({
    id: 'l2_sec1',
    title: 'Section 1: Overview',
    depth: 2,
    parentTaskId: 'l1_desc',
    priority: 'high',
    assigneeLinkedUserId: 'user_1',
  });
  const sec2 = makeTask({
    id: 'l2_sec2',
    title: 'Section 2: Findings',
    depth: 2,
    parentTaskId: 'l1_desc',
    priority: 'low',
    assigneeLinkedUserId: 'user_1',
  });
  const unrelatedLow = makeTask({
    id: 'l0_other',
    title: 'Archive notes',
    depth: 0,
    parentTaskId: null,
    priority: 'low',
    assigneeLinkedUserId: 'user_1',
  });

  // Strict max-depth 2 check
  assert.equal(getTaskDepth(root), 0);
  assert.equal(getTaskDepth(subDesc), 1);
  assert.equal(getTaskDepth(sec1), 2);
  assert.equal(canAddChildTask(root), true);
  assert.equal(canAddChildTask(subDesc), true);
  assert.equal(canAddChildTask(sec1), false);
  assert.equal(getChildLevelLabel(0), 'Subtask');
  assert.equal(getChildLevelLabel(1), 'Sub-subtask');
  assert.equal(getChildLevelLabel(2), null);

  // Cascade descendant lookup collects L1 + L2
  assert.deepEqual(
    collectDescendantTaskIds('l0_report', [root, subTitle, subDesc, sec1, sec2, unrelatedLow]).sort(),
    ['l1_desc', 'l1_title', 'l2_sec1', 'l2_sec2'],
  );

  // Tree sort keeps L0 -> L1 -> L2 grouped together, blocks parents with incomplete children, and picks L2 Next Action
  const initial = analyzeProjectTasksGTD([unrelatedLow, sec2, subDesc, root, sec1, subTitle], {
    viewerUserId: 'user_1',
    viewerIsAdmin: false,
  });

  assert.deepEqual(
    initial.sortedTasks.map((t) => t.id),
    ['l0_report', 'l1_desc', 'l2_sec1', 'l2_sec2', 'l1_title', 'l0_other'],
  );
  assert.equal(initial.metaById.l0_report.isBlocked, true);
  assert.equal(initial.metaById.l0_report.incompleteChildrenCount, 1);
  assert.equal(initial.metaById.l1_desc.isBlocked, true);
  assert.equal(initial.metaById.l1_desc.incompleteChildrenCount, 2);
  assert.equal(initial.metaById.l2_sec1.isReadyNextAction, true);
  assert.deepEqual(initial.metaById.l2_sec1.parentChainTitles, ['Assessor Report', 'Description']);
  assert.equal(
    getNextActionForMember(initial.sortedTasks, initial.metaById, 'user_1')?.id,
    'l2_sec1',
  );

  // Once both L2 sub-subtasks are done, L1 Description is ready only if it had no children;
  // with bottom-up auto-completion, completing all L2 children auto-completes L1 Description and L0 Assessor Report!
  const afterOneSecDone = analyzeProjectTasksGTD(
    [
      root,
      subTitle,
      subDesc,
      { ...sec1, status: 'done' },
      sec2,
      unrelatedLow,
    ],
    { viewerUserId: 'user_1', viewerIsAdmin: false },
  );
  assert.equal(afterOneSecDone.metaById.l1_desc.hasChildren, true);
  assert.equal(afterOneSecDone.metaById.l1_desc.completionPct, 50);
  assert.equal(afterOneSecDone.metaById.l1_desc.isReadyNextAction, false);
  assert.equal(afterOneSecDone.metaById.l0_report.completionPct, 50);

  const afterAllSecDone = [
    root,
    subTitle,
    subDesc,
    { ...sec1, status: 'done' as const },
    { ...sec2, status: 'done' as const },
    unrelatedLow,
  ];
  const cascadeDonePatches = computeParentAutoStatusUpdates(afterAllSecDone);
  assert.deepEqual(cascadeDonePatches, [
    { taskId: 'l1_desc', nextStatus: 'done' },
    { taskId: 'l0_report', nextStatus: 'done' },
  ]);

  // Adding a new incomplete subtask under a done L0 parent reverts L0 back to todo
  const withNewSubtask = [
    { ...root, status: 'done' as const },
    subTitle,
    { ...subDesc, status: 'done' as const },
    { ...sec1, status: 'done' as const },
    { ...sec2, status: 'done' as const },
    makeTask({ id: 'l1_summary', title: 'Executive Summary', depth: 1, parentTaskId: 'l0_report', status: 'todo' }),
  ];
  const revertPatches = computeParentAutoStatusUpdates(withNewSubtask);
  assert.deepEqual(revertPatches, [{ taskId: 'l0_report', nextStatus: 'todo' }]);
});

test('calculateCompletionPct and formatCompletionPctLabel match exact fractional truncation rules', () => {
  assert.equal(calculateCompletionPct(0, 3), 0);
  assert.equal(calculateCompletionPct(1, 3), 33.33);
  assert.equal(calculateCompletionPct(2, 3), 66.66);
  assert.equal(calculateCompletionPct(3, 3), 100);
  assert.equal(calculateCompletionPct(1, 2), 50);
  assert.equal(formatCompletionPctLabel(2, 3), '66.66%');
  assert.equal(formatCompletionPctLabel(1, 3), '33.33%');
  assert.equal(formatCompletionPctLabel(1, 2), '50%');
});

test('parents inherit latest child dueDate and unique leaf performers bottom-up (L2 -> L1 -> L0)', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const tasks: ProjectTask[] = [
    makeTask({
      id: 'p_l0',
      title: 'Assessor Report',
      depth: 0,
      parentTaskId: null,
      dueDate: '2026-12-20', // stale direct due date should be ignored because children decide it
      assigneeMemberId: 'pm_stale',
      assigneeName: 'StaleOwner',
      assigneeLinkedUserId: 'u_stale',
    }),
    makeTask({
      id: 'p_l1_title',
      title: 'Give the Title',
      depth: 1,
      parentTaskId: 'p_l0',
      dueDate: '2026-12-03',
      assigneeMemberId: 'pm_shubho',
      assigneeName: 'Shubho',
      assigneeLinkedUserId: 'u_shubho',
    }),
    makeTask({
      id: 'p_l1_desc',
      title: 'Description',
      depth: 1,
      parentTaskId: 'p_l0',
      dueDate: '2026-12-15', // stale direct due date
      assigneeMemberId: 'pm_stale2',
      assigneeName: 'StaleSubOwner',
      assigneeLinkedUserId: 'u_stale2',
    }),
    makeTask({
      id: 'p_l2_sec1',
      title: 'Section 1',
      depth: 2,
      parentTaskId: 'p_l1_desc',
      dueDate: '2026-12-04',
      assigneeMemberId: 'pm_tanjil',
      assigneeName: 'Tanjil',
      assigneeLinkedUserId: 'u_tanjil',
    }),
    makeTask({
      id: 'p_l2_sec2',
      title: 'Section 2',
      depth: 2,
      parentTaskId: 'p_l1_desc',
      dueDate: '2026-12-08',
      assigneeMemberId: 'pm_pedro',
      assigneeName: 'Pedro',
      assigneeLinkedUserId: 'u_pedro',
    }),
    makeTask({
      id: 'p_l2_sec3',
      title: 'Section 3',
      depth: 2,
      parentTaskId: 'p_l1_desc',
      dueDate: '2026-12-06',
      assigneeMemberId: 'pm_pedro',
      assigneeName: 'Pedro', // duplicate performer across two babies -> deduped on parents
      assigneeLinkedUserId: 'u_pedro',
    }),
  ];

  const { metaById } = analyzeProjectTasksGTD(tasks, { now, viewerIsAdmin: true });

  // Parents inherit latest child dueDate bottom-up (2026-12-08)
  assert.equal(metaById.p_l1_desc.effectiveDueDate, '2026-12-08');
  assert.equal(metaById.p_l0.effectiveDueDate, '2026-12-08');
  assert.equal(metaById.p_l1_desc.dueInfo?.label, 'Due 2026-12-08');
  assert.equal(metaById.p_l0.dueInfo?.label, 'Due 2026-12-08');

  // Performers are inherited strictly from leaf babies, deduped, ignoring parent stale fields
  assert.deepEqual(metaById.p_l1_title.inheritedPerformerNames, ['Shubho']);
  assert.deepEqual(metaById.p_l1_desc.inheritedPerformerNames, ['Tanjil', 'Pedro']);
  assert.deepEqual(metaById.p_l0.inheritedPerformerNames, ['Shubho', 'Tanjil', 'Pedro']);

  // computeParentAutoRollups clears stale parent assignee fields and sets latest dueDate
  const patches = computeParentAutoRollups(tasks);
  assert.deepEqual(patches, [
    {
      taskId: 'p_l1_desc',
      nextStatus: 'todo',
      nextDueDate: '2026-12-08',
      clearAssignee: true,
    },
    {
      taskId: 'p_l0',
      nextStatus: 'todo',
      nextDueDate: '2026-12-08',
      clearAssignee: true,
    },
  ]);

  // Removing the latest child drops parent dueDate to the next latest child (2026-12-06)
  const afterRemovingLatest = tasks.filter((t) => t.id !== 'p_l2_sec2');
  const rollupsAfterDelete = computeParentAutoRollups(afterRemovingLatest);
  assert.equal(rollupsAfterDelete.find((p) => p.taskId === 'p_l1_desc')?.nextDueDate, '2026-12-06');
  assert.equal(rollupsAfterDelete.find((p) => p.taskId === 'p_l0')?.nextDueDate, '2026-12-06');
});

test('prevents circular dependencies: subtasks and sub-subtasks cannot select parent or ancestor as requirement', () => {
  const root = makeTask({ id: 't0', title: 'Main Task', depth: 0, parentTaskId: null });
  const sub = makeTask({ id: 's1', title: 'Subtask', depth: 1, parentTaskId: 't0' });
  const subSubA = makeTask({ id: 'ss1', title: 'Sub-subtask A', depth: 2, parentTaskId: 's1' });
  const subSubB = makeTask({ id: 'ss2', title: 'Sub-subtask B', depth: 2, parentTaskId: 's1' });
  const siblingSub = makeTask({ id: 's2', title: 'Sibling Subtask', depth: 1, parentTaskId: 't0' });
  const downstreamExternal = makeTask({
    id: 'ext_after_t0',
    title: 'After Main Task',
    depth: 0,
    dependsOnTaskIds: ['t0'],
  });
  const independent = makeTask({ id: 'ext_ok', title: 'Independent Setup', depth: 0 });

  const tasks = [root, sub, subSubA, subSubB, siblingSub, downstreamExternal, independent];

  assert.deepEqual(collectAncestorTaskIds('s1', tasks), ['s1', 't0']);

  // Creating a new L2 sub-subtask under s1 must forbid s1, t0, AND ext_after_t0 (which waits on t0),
  // while allowing ss1, ss2, s2, and independent tasks.
  const forbiddenNewChild = getForbiddenDependencyTaskIds({ parentTaskId: 's1', tasks });
  assert.equal(forbiddenNewChild.has('s1'), true);
  assert.equal(forbiddenNewChild.has('t0'), true);
  assert.equal(forbiddenNewChild.has('ext_after_t0'), true);
  assert.equal(forbiddenNewChild.has('ss1'), false);
  assert.equal(forbiddenNewChild.has('s2'), false);
  assert.equal(forbiddenNewChild.has('ext_ok'), false);

  // Editing existing ss2 under s1 also forbids self, s1, t0, and ext_after_t0
  const sanitizedForChild = sanitizeProjectTaskDependencies({
    taskId: 'ss2',
    candidateDepIds: ['s1', 't0', 'ss2', 'ext_after_t0', 'ss1', 'ext_ok'],
    tasks,
  });
  assert.deepEqual(sanitizedForChild, ['ss1', 'ext_ok']);

  // Editing parent s1 forbids selecting its own children (ss1, ss2) or its parent (t0)
  const forbiddenParentEdit = getForbiddenDependencyTaskIds({ taskId: 's1', tasks });
  assert.equal(forbiddenParentEdit.has('ss1'), true);
  assert.equal(forbiddenParentEdit.has('ss2'), true);
  assert.equal(forbiddenParentEdit.has('t0'), true);
  assert.equal(forbiddenParentEdit.has('ext_ok'), false);

  // Even if legacy data already contained parent 's1' inside ss1.dependsOnTaskIds, GTD analysis ignores it so ss1 is not deadlocked
  const legacyDeadlockTasks = tasks.map((t) =>
    t.id === 'ss1' ? { ...t, dependsOnTaskIds: ['s1', 't0'] } : t,
  );
  const { metaById } = analyzeProjectTasksGTD(legacyDeadlockTasks, { viewerIsAdmin: false });
  assert.equal(metaById.ss1.isBlocked, false);
  assert.equal(metaById.ss1.isReadyNextAction, true);
});


