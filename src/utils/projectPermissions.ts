import type { NetworkPerson, ProjectInvite, ProjectMember, ProjectTask } from '../types/trackflow';

export type ProjectPersonInviteState = 'member' | 'pending' | 'available';

export function buildProjectInviteId(projectId: string, inviteeId: string): string {
  return `pinv_${projectId}_${inviteeId}`;
}

export function canUserSubmitProjectTask(
  task: Pick<ProjectTask, 'status' | 'assigneeLinkedUserId'>,
  userId: string | null | undefined,
  isAdmin: boolean,
  isBlocked = false,
  hasChildren = false,
): boolean {
  if (!userId || isAdmin || hasChildren) return false;
  if (task.status !== 'todo' || isBlocked) return false;
  return task.assigneeLinkedUserId === userId || !task.assigneeLinkedUserId;
}

export function canAdminAcceptProjectTask(
  task: Pick<ProjectTask, 'status'>,
  isAdmin: boolean,
  hasChildren = false,
): boolean {
  return isAdmin && !hasChildren && task.status === 'submitted';
}

export function canUserCompleteProjectTask(
  task: Pick<ProjectTask, 'status' | 'assigneeLinkedUserId'>,
  userId: string | null | undefined,
  isAdmin: boolean,
  isBlocked = false,
  hasChildren = false,
): boolean {
  if (!userId || hasChildren) return false;
  if (isAdmin) return true;
  return canUserSubmitProjectTask(task, userId, false, isBlocked, false);
}

export function getProjectInviteStateForPerson(
  person: Pick<NetworkPerson, 'id' | 'linkedUserId' | 'name'>,
  members: Array<Pick<ProjectMember, 'networkPersonId' | 'linkedUserId' | 'name'>>,
  pendingInvites: Array<Pick<ProjectInvite, 'inviteeId' | 'networkPersonId' | 'status'>>,
): ProjectPersonInviteState {
  const isMember = members.some(
    (m) =>
      (person.linkedUserId && m.linkedUserId === person.linkedUserId) ||
      m.networkPersonId === person.id ||
      m.name.toLowerCase() === person.name.toLowerCase(),
  );
  if (isMember) return 'member';

  const hasPendingInvite = pendingInvites.some(
    (inv) =>
      inv.status === 'pending' &&
      ((person.linkedUserId && inv.inviteeId === person.linkedUserId) ||
        inv.networkPersonId === person.id),
  );
  if (hasPendingInvite) return 'pending';

  return 'available';
}
