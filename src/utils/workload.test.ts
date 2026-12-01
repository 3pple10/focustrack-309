import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateWorkloadPct,
  computePersonWorkload,
  getWorkloadStatus,
  pickBestAssigneeByWorkload,
  sortPersonalTasksForDisplay,
} from './workload.ts';
import type { NetworkPerson, ProjectTask } from '../types/trackflow.ts';

test('workload thresholds map 0-40 Free, 41-70 Medium, 71+ Busy', () => {
  assert.equal(calculateWorkloadPct(0), 0);
  assert.equal(getWorkloadStatus(calculateWorkloadPct(2)), 'free'); // 30%
  assert.equal(getWorkloadStatus(40), 'free');
  assert.equal(getWorkloadStatus(41), 'medium');
  assert.equal(getWorkloadStatus(calculateWorkloadPct(3)), 'medium'); // 45%
  assert.equal(getWorkloadStatus(70), 'medium');
  assert.equal(getWorkloadStatus(71), 'busy');
  assert.equal(getWorkloadStatus(calculateWorkloadPct(5)), 'busy'); // 75%
  assert.equal(calculateWorkloadPct(12), 100);
});

test('sortPersonalTasksForDisplay places earlier time first, then starred and higher importance at equal times', () => {
  const sorted = sortPersonalTasksForDisplay([
    { id: '1', status: 'active', scheduledTime: '14:00', starred: false, priority: 'low', createdAt: 'a' },
    { id: '2', status: 'active', scheduledTime: '09:00', starred: false, priority: 'medium', createdAt: 'b' },
    { id: '3', status: 'active', scheduledTime: '09:00', starred: true, priority: 'high', createdAt: 'c' },
    { id: '4', status: 'done', scheduledTime: '08:00', starred: true, priority: 'high', createdAt: 'd' },
  ]);

  assert.deepEqual(
    sorted.map((t) => t.id),
    ['3', '2', '1', '4'],
  );
});

test('pickBestAssigneeByWorkload strictly prefers Free lower-workload candidates over Busy specialists', () => {
  const chosen = pickBestAssigneeByWorkload({
    roleTag: 'Coder',
    taskTitle: 'Build product checkout API',
    candidates: [
      {
        memberId: 'm_nasar',
        name: 'Nasar',
        roleTitle: 'Full Stack Coder',
        skills: ['Coder', 'API'],
        workloadPct: 75,
        workloadStatus: 'busy',
      },
      {
        memberId: 'm_tanjil',
        name: 'Tanjil',
        roleTitle: 'Coder',
        skills: ['Coder', 'Frontend', 'Backend'],
        workloadPct: 15,
        workloadStatus: 'free',
      },
    ],
  });

  assert.equal(chosen?.name, 'Tanjil');
  assert.equal(chosen?.workloadStatus, 'free');
});

test('computePersonWorkload adds active project tasks to base personal tasks dynamically', () => {
  const person: NetworkPerson = {
    id: 'net_shubho',
    ownerId: 'u1',
    name: 'Shubho',
    roleLabel: 'UX Designer',
    skills: ['UX Designer'],
    basePersonalTasks: 1,
    isDemo: true,
    createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:00:00Z',
  };
  const projectTasks: ProjectTask[] = [
    {
      id: 'pt1',
      projectId: 'p1',
      adminId: 'u1',
      memberIds: ['u1'],
      title: 'Design homepage wireframe',
      description: '',
      priority: 'high',
      assigneeName: 'Shubho',
      status: 'todo',
      createdAt: '2026-11-28T00:00:00Z',
      updatedAt: '2026-11-28T00:00:00Z',
    },
    {
      id: 'pt2',
      projectId: 'p1',
      adminId: 'u1',
      memberIds: ['u1'],
      title: 'Completed logo task',
      description: '',
      priority: 'low',
      assigneeName: 'Shubho',
      status: 'done',
      createdAt: '2026-11-28T00:00:00Z',
      updatedAt: '2026-11-28T00:00:00Z',
    },
  ];

  const summary = computePersonWorkload({ person, allProjectTasks: projectTasks });
  assert.equal(summary.personalTaskCount, 1);
  assert.equal(summary.projectTaskCount, 1);
  assert.equal(summary.totalActiveTasks, 2);
  assert.equal(summary.workloadPct, 30);
  assert.equal(summary.workloadStatus, 'free');
});
