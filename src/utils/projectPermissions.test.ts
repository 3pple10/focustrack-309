import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectInviteId,
  canAdminAcceptProjectTask,
  canUserCompleteProjectTask,
  canUserSubmitProjectTask,
  getProjectInviteStateForPerson,
} from './projectPermissions';

test('buildProjectInviteId creates deterministic pinv_<projectId>_<inviteeId> key', () => {
  assert.equal(buildProjectInviteId('proj_1', 'user_2'), 'pinv_proj_1_user_2');
});

test('canUserSubmitProjectTask and canAdminAcceptProjectTask enforce submission vs Admin acceptance rules', () => {
  // Member can submit unblocked own or unassigned todo task
  assert.equal(
    canUserSubmitProjectTask({ status: 'todo', assigneeLinkedUserId: 'u_member' }, 'u_member', false, false),
    true,
  );
  assert.equal(
    canUserSubmitProjectTask({ status: 'todo', assigneeLinkedUserId: null }, 'u_member', false, false),
    true,
  );
  // Member cannot submit blocked, already submitted, done, or another user's task
  assert.equal(
    canUserSubmitProjectTask({ status: 'todo', assigneeLinkedUserId: 'u_member' }, 'u_member', false, true),
    false,
  );
  assert.equal(
    canUserSubmitProjectTask({ status: 'submitted', assigneeLinkedUserId: 'u_member' }, 'u_member', false, false),
    false,
  );
  assert.equal(
    canUserSubmitProjectTask({ status: 'todo', assigneeLinkedUserId: 'u_other' }, 'u_member', false, false),
    false,
  );
  assert.equal(
    canUserSubmitProjectTask({ status: 'done', assigneeLinkedUserId: 'u_member' }, 'u_member', false, false),
    false,
  );
  // Only Admin can accept submitted tasks
  assert.equal(canAdminAcceptProjectTask({ status: 'submitted' }, true), true);
  assert.equal(canAdminAcceptProjectTask({ status: 'submitted' }, false), false);
  assert.equal(canAdminAcceptProjectTask({ status: 'todo' }, true), false);
  assert.equal(
    canUserCompleteProjectTask({ status: 'submitted', assigneeLinkedUserId: 'u_other' }, 'u_admin', true),
    true,
  );
  assert.equal(
    canUserCompleteProjectTask({ status: 'todo', assigneeLinkedUserId: null }, null, false),
    false,
  );
  // Neither Admin nor Member can manually submit or complete a parent task with children
  assert.equal(
    canUserSubmitProjectTask({ status: 'todo', assigneeLinkedUserId: 'u_member' }, 'u_member', false, false, true),
    false,
  );
  assert.equal(
    canUserCompleteProjectTask({ status: 'todo', assigneeLinkedUserId: 'u_admin' }, 'u_admin', true, false, true),
    false,
  );
  assert.equal(canAdminAcceptProjectTask({ status: 'submitted' }, true, true), false);
});

test('getProjectInviteStateForPerson distinguishes member, pending, and available states', () => {
  const members = [
    { networkPersonId: 'np_1', linkedUserId: 'uid_1', name: 'Shubho' },
  ];
  const pendingInvites = [
    { inviteeId: 'uid_2', networkPersonId: 'np_2', status: 'pending' as const },
    { inviteeId: 'uid_3', networkPersonId: 'np_3', status: 'declined' as const },
  ];

  assert.equal(
    getProjectInviteStateForPerson({ id: 'np_1', linkedUserId: 'uid_1', name: 'Shubho' }, members, pendingInvites),
    'member',
  );
  assert.equal(
    getProjectInviteStateForPerson({ id: 'np_2', linkedUserId: 'uid_2', name: 'Tanjil' }, members, pendingInvites),
    'pending',
  );
  assert.equal(
    getProjectInviteStateForPerson({ id: 'np_3', linkedUserId: 'uid_3', name: 'Pedro' }, members, pendingInvites),
    'available',
  );
});
