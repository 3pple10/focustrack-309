import test from 'node:test';
import assert from 'node:assert/strict';
import type { PersonalTask } from '../types/trackflow';
import {
  canAddPersonalChildTask,
  collectPersonalDescendantIds,
  computePersonalParentAutoUpdates,
  getPersonalChildLevelLabel,
  organizePersonalTasksHierarchy,
} from './personalHierarchy';

function makePersonalTask(overrides: Partial<PersonalTask> & { id: string; title: string }): PersonalTask {
  return {
    userId: 'u1',
    notes: '',
    scheduledTime: null,
    scheduledDate: '2026-12-01',
    priority: 'medium',
    starred: false,
    alarmTime: null,
    alarmTriggered: false,
    status: 'active',
    source: 'manual',
    parentTaskId: null,
    depth: 0,
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
    ...overrides,
  };
}

test('0->1->2 depth cap, hierarchical grouping, and percentage progress calculation', () => {
  const l0 = makePersonalTask({ id: 't0', title: 'Exam Prep', depth: 0 });
  const l1a = makePersonalTask({ id: 't1a', title: 'Chapter 1', parentTaskId: 't0', depth: 1, status: 'done', createdAt: '2026-12-01T08:01:00Z' });
  const l1b = makePersonalTask({ id: 't1b', title: 'Chapter 2', parentTaskId: 't0', depth: 1, status: 'done', createdAt: '2026-12-01T08:02:00Z' });
  const l1c = makePersonalTask({ id: 't1c', title: 'Chapter 3', parentTaskId: 't0', depth: 1, status: 'active' });
  const l2 = makePersonalTask({ id: 't2', title: 'Practice Quiz', parentTaskId: 't1c', depth: 2, status: 'active' });

  assert.equal(canAddPersonalChildTask(l0), true);
  assert.equal(canAddPersonalChildTask(l1c), true);
  assert.equal(canAddPersonalChildTask(l2), false);
  assert.equal(getPersonalChildLevelLabel(0), 'Subtask');
  assert.equal(getPersonalChildLevelLabel(1), 'Sub-subtask');
  assert.equal(getPersonalChildLevelLabel(2), null);

  const { sortedTasks, metaById } = organizePersonalTasksHierarchy([l2, l1c, l0, l1b, l1a]);
  assert.deepEqual(
    sortedTasks.map((t) => t.id),
    ['t0', 't1c', 't2', 't1a', 't1b'],
  );
  assert.equal(metaById['t0'].completionPct, 66.66);
  assert.equal(metaById['t0'].childrenDoneCount, 2);
  assert.equal(metaById['t0'].childrenCount, 3);
  assert.equal(metaById['t1c'].completionPct, 0);
  assert.equal(metaById['t1c'].hasChildren, true);
  assert.equal(metaById['t2'].hasChildren, false);
});

test('bottom-up parent auto-completion cascades L2 -> L1 -> L0 and reopens when child becomes active', () => {
  const l0 = makePersonalTask({ id: 't0', title: 'Report', depth: 0, status: 'active' });
  const l1 = makePersonalTask({ id: 't1', title: 'Body', parentTaskId: 't0', depth: 1, status: 'active' });
  const l2 = makePersonalTask({ id: 't2', title: 'Charts', parentTaskId: 't1', depth: 2, status: 'done' });

  const updatesToDone = computePersonalParentAutoUpdates([l0, l1, l2]);
  assert.deepEqual(updatesToDone, [
    { taskId: 't1', nextStatus: 'done' },
    { taskId: 't0', nextStatus: 'done' },
  ]);

  const reopened = computePersonalParentAutoUpdates([
    { ...l0, status: 'done' },
    { ...l1, status: 'done' },
    { ...l2, status: 'active' },
  ]);
  assert.deepEqual(reopened, [
    { taskId: 't1', nextStatus: 'active' },
    { taskId: 't0', nextStatus: 'active' },
  ]);
});

test('collectPersonalDescendantIds collects all nested subtasks and sub-subtasks for cascade delete', () => {
  const tasks = [
    makePersonalTask({ id: 't0', title: 'Root', depth: 0 }),
    makePersonalTask({ id: 't1', title: 'Sub', parentTaskId: 't0', depth: 1 }),
    makePersonalTask({ id: 't2', title: 'SubSub', parentTaskId: 't1', depth: 2 }),
    makePersonalTask({ id: 'other', title: 'Other', depth: 0 }),
  ];

  assert.deepEqual(collectPersonalDescendantIds('t0', tasks), ['t1', 't2']);
  assert.deepEqual(collectPersonalDescendantIds('t1', tasks), ['t2']);
  assert.deepEqual(collectPersonalDescendantIds('t2', tasks), []);
});
