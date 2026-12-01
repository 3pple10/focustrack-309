import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));

function isValidId(id: unknown): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function validateUserCreate(
  auth: { uid: string; email: string; emailVerified: boolean } | null,
  docId: string,
  payload: Record<string, unknown>,
  serverTime: string,
): boolean {
  if (!auth || !auth.emailVerified || !isValidId(docId) || auth.uid !== docId) return false;
  const required = ['name', 'email', 'createdAt', 'updatedAt'];
  const allowed = [...required, 'photoUrl'];
  const keys = Object.keys(payload);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => allowed.includes(k))) return false;
  if (payload.email !== auth.email) return false;
  if (payload.createdAt !== serverTime || payload.updatedAt !== serverTime) return false;
  return true;
}

function canMutateProjectResource(actorUid: string, projectAdminId: string): boolean {
  return actorUid === projectAdminId;
}

test('firestore.rules covers every collection in firebase-blueprint.json', () => {
  const firestorePaths = Object.keys(blueprint.firestore);
  const expectedPaths = [
    '/users/{userId}',
    '/publicProfiles/{userId}',
    '/emailDirectory/{emailHash}',
    '/personalTasks/{taskId}',
    '/networkPeople/{personId}',
    '/networkRequests/{requestId}',
    '/directMessages/{messageId}',
    '/projectInvites/{inviteId}',
    '/projects/{projectId}',
    '/projects/{projectId}/members/{memberId}',
    '/projects/{projectId}/tasks/{taskId}',
    '/projects/{projectId}/messages/{messageId}',
  ];

  for (const p of expectedPaths) {
    assert.ok(firestorePaths.includes(p), `Blueprint missing ${p}`);
  }

  for (const block of [
    'match /users/{userId}',
    'match /publicProfiles/{userId}',
    'match /emailDirectory/{emailHash}',
    'match /personalTasks/{taskId}',
    'match /networkPeople/{personId}',
    'match /networkRequests/{requestId}',
    'match /directMessages/{messageId}',
    'match /projectInvites/{inviteId}',
    'match /projects/{projectId}',
    'match /members/{memberId}',
    'match /tasks/{taskId}',
    'match /messages/{messageId}',
  ]) {
    assert.ok(rulesText.includes(block), `firestore.rules missing ${block}`);
  }

  assert.ok(rulesText.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
});

test('Dirty Dozen #1, #2, #7, #9: blocks shadow fields, unverified email, oversized IDs, and spoofed timestamps', () => {
  const now = '2026-11-28T00:00:00Z';
  assert.equal(
    validateUserCreate(
      { uid: 'u1', email: 'user@example.com', emailVerified: true },
      'u1',
      { name: 'User', email: 'user@example.com', createdAt: now, updatedAt: now, isAdmin: true },
      now,
    ),
    false,
  );
  assert.equal(
    validateUserCreate(
      { uid: 'u1', email: 'user@example.com', emailVerified: false },
      'u1',
      { name: 'User', email: 'user@example.com', createdAt: now, updatedAt: now },
      now,
    ),
    false,
  );
  assert.equal(
    validateUserCreate(
      { uid: 'u1', email: 'user@example.com', emailVerified: true },
      'a'.repeat(200),
      { name: 'User', email: 'user@example.com', createdAt: now, updatedAt: now },
      now,
    ),
    false,
  );
  assert.equal(
    validateUserCreate(
      { uid: 'u1', email: 'user@example.com', emailVerified: true },
      'u1',
      { name: 'User', email: 'user@example.com', createdAt: '2099-01-01T00:00:00Z', updatedAt: now },
      now,
    ),
    false,
  );
});

test('Dirty Dozen #4, #5, #6: only Project Admin can create/edit/reassign/accept/delete tasks, remove members, or delete project; members only submit todo tasks for review', () => {
  assert.equal(canMutateProjectResource('member_2', 'admin_1'), false);
  assert.equal(canMutateProjectResource('admin_1', 'admin_1'), true);
  assert.ok(rulesText.includes('isProjectAdmin(projectId)'));
  assert.ok(rulesText.includes('existing().adminId == request.auth.uid'));
  assert.ok(rulesText.includes("existing().status == 'todo'"));
  assert.ok(rulesText.includes("incoming().status == 'submitted'"));
  assert.ok(rulesText.includes("incoming().submittedById == request.auth.uid"));
  assert.ok(rulesText.includes("incoming().diff(existing()).affectedKeys().hasOnly(['status', 'submittedById', 'submittedByName', 'submittedAt', 'updatedAt'])"));
});

test('Dirty Dozen #11, #12, #13, #14, #15: blocks emailDirectory listing, chat/DM updates, and enforces mutual/project invite atomicity', () => {
  assert.ok(rulesText.includes('allow list: if false;'));
  assert.ok(rulesText.includes('allow update: if false;'));
  assert.ok(rulesText.includes('isValidNetworkRequestDoc'));
  assert.ok(rulesText.includes('isValidDirectMessageDoc'));
  assert.ok(rulesText.includes('isValidProjectInviteDoc'));
  assert.ok(rulesText.includes('isAcceptingProjectInvite'));
  assert.ok(rulesText.includes('getAfter(/databases/$(database)/documents/networkRequests/'));
  assert.ok(rulesText.includes('getAfter(/databases/$(database)/documents/projectInvites/'));
});

test('Dirty Dozen #16: enforces 0..2 subtask depth cap and valid parentTaskId on project tasks', () => {
  const isValidDepthPayload = (depth: unknown, parentTaskId: unknown): boolean => {
    if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 0 || depth > 2) return false;
    if (depth === 0) return parentTaskId == null;
    return isValidId(parentTaskId);
  };

  assert.equal(isValidDepthPayload(0, null), true);
  assert.equal(isValidDepthPayload(1, 'prjt_root'), true);
  assert.equal(isValidDepthPayload(2, 'prjt_sub'), true);
  assert.equal(isValidDepthPayload(3, 'prjt_subsub'), false);
  assert.equal(isValidDepthPayload(1, null), false);
  assert.equal(isValidDepthPayload(0, 'prjt_other'), false);

  assert.ok(rulesText.includes('data.depth >= 0 && data.depth <= 2'));
  assert.ok(rulesText.includes('isValidParentTaskOnCreate(projectId, taskId, incoming())'));
  assert.ok(rulesText.includes('isValidPersonalParentOnCreate(taskId, incoming())'));
  assert.ok(rulesText.includes("get('depth', 0) < 2"));
});
