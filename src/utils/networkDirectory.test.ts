import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConversationId,
  filterAvailableUsers,
  validateNetworkAddTarget,
} from './networkDirectory.ts';
import type { NetworkPerson, NetworkRequest, PublicProfile } from '../types/trackflow.ts';

const PROFILES: PublicProfile[] = [
  {
    id: 'uid_self',
    name: 'Pedro',
    roleLabel: 'Owner',
    skills: ['Product'],
    activeTaskCount: 1,
    workloadPct: 15,
    workloadStatus: 'free',
    isDiscoverable: true,
    updatedAt: '2026-11-29T00:00:00Z',
  },
  {
    id: 'uid_ayesha',
    name: 'Ayesha',
    roleLabel: 'UX Designer',
    skills: ['Figma', 'UI'],
    activeTaskCount: 2,
    workloadPct: 30,
    workloadStatus: 'free',
    isDiscoverable: true,
    updatedAt: '2026-11-29T00:00:00Z',
  },
  {
    id: 'uid_tanvir',
    name: 'Tanvir',
    roleLabel: 'Backend Coder',
    skills: ['Node.js', 'Database'],
    activeTaskCount: 4,
    workloadPct: 60,
    workloadStatus: 'medium',
    isDiscoverable: true,
    updatedAt: '2026-11-29T00:00:00Z',
  },
  {
    id: 'uid_saimoon',
    name: 'Saimoon',
    roleLabel: 'QA & DevOps',
    skills: ['Testing'],
    activeTaskCount: 3,
    workloadPct: 45,
    workloadStatus: 'medium',
    isDiscoverable: true,
    updatedAt: '2026-11-29T00:00:00Z',
  },
];

const EXISTING: NetworkPerson[] = [
  {
    id: 'net_1',
    ownerId: 'uid_self',
    name: 'Tanvir',
    email: 'tanvir@trackflow.demo',
    roleLabel: 'Backend Coder',
    skills: ['Node.js'],
    basePersonalTasks: 0,
    linkedUserId: 'uid_tanvir',
    isDemo: false,
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
  },
];

const REQUESTS: NetworkRequest[] = [
  {
    id: 'req_1',
    senderId: 'uid_saimoon',
    senderName: 'Saimoon',
    senderRoleLabel: 'QA & DevOps',
    senderSkills: ['Testing'],
    receiverId: 'uid_self',
    receiverName: 'Pedro',
    receiverRoleLabel: 'Owner',
    receiverSkills: ['Product'],
    participantIds: ['uid_saimoon', 'uid_self'],
    status: 'pending',
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
  },
];

test('filterAvailableUsers excludes self, maps connection states, and filters by search', () => {
  const all = filterAvailableUsers({
    profiles: PROFILES,
    currentUserId: 'uid_self',
    existingNetworkPeople: EXISTING,
    networkRequests: REQUESTS,
  });

  assert.equal(all.length, 3);
  assert.equal(all.find((u) => u.id === 'uid_ayesha')?.connectionState, 'available');
  assert.equal(all.find((u) => u.id === 'uid_saimoon')?.connectionState, 'pending_incoming');
  assert.equal(all.find((u) => u.id === 'uid_tanvir')?.connectionState, 'connected');

  const filtered = filterAvailableUsers({
    profiles: PROFILES,
    currentUserId: 'uid_self',
    existingNetworkPeople: EXISTING,
    networkRequests: REQUESTS,
    searchQuery: 'figma',
  });
  assert.deepEqual(filtered.map((u) => u.id), ['uid_ayesha']);
});

test('validateNetworkAddTarget rejects empty id, self, duplicates, and pending requests', () => {
  assert.equal(
    validateNetworkAddTarget({
      targetUserId: '',
      targetName: 'Ghost',
      currentUserId: 'uid_self',
      existingNetworkPeople: EXISTING,
      networkRequests: REQUESTS,
    }).ok,
    false,
  );
  assert.equal(
    validateNetworkAddTarget({
      targetUserId: 'uid_self',
      targetName: 'Pedro',
      currentUserId: 'uid_self',
      existingNetworkPeople: EXISTING,
      networkRequests: REQUESTS,
    }).ok,
    false,
  );
  assert.equal(
    validateNetworkAddTarget({
      targetUserId: 'uid_tanvir',
      targetName: 'Tanvir',
      currentUserId: 'uid_self',
      existingNetworkPeople: EXISTING,
      networkRequests: REQUESTS,
    }).ok,
    false,
  );
  assert.equal(
    validateNetworkAddTarget({
      targetUserId: 'uid_saimoon',
      targetName: 'Saimoon',
      currentUserId: 'uid_self',
      existingNetworkPeople: EXISTING,
      networkRequests: REQUESTS,
    }).ok,
    false,
  );
  assert.equal(
    validateNetworkAddTarget({
      targetUserId: 'uid_ayesha',
      targetName: 'Ayesha',
      currentUserId: 'uid_self',
      existingNetworkPeople: EXISTING,
      networkRequests: REQUESTS,
    }).ok,
    true,
  );
});

test('buildConversationId is deterministic regardless of participant order', () => {
  assert.equal(buildConversationId('uid_b', 'uid_a'), 'dm_uid_a_uid_b');
  assert.equal(buildConversationId('uid_a', 'uid_b'), 'dm_uid_a_uid_b');
});
