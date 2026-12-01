import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectTask } from '../types/trackflow';
import {
  analyzeProjectTasksGTD,
  computeDueDateFromDays,
  getDueDateUrgency,
  getNextActionForMember,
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
