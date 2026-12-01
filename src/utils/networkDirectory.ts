import type { NetworkPerson, NetworkRequest, PublicProfile } from '../types/trackflow';

export type DirectoryConnectionState =
  | 'connected'
  | 'pending_outgoing'
  | 'pending_incoming'
  | 'available';

export interface AvailableDirectoryUser extends PublicProfile {
  alreadyInNetwork: boolean;
  connectionState: DirectoryConnectionState;
  pendingRequestId: string | null;
}

export function buildConversationId(uidA: string, uidB: string): string {
  const [first, second] = [uidA.trim(), uidB.trim()].sort();
  return `dm_${first}_${second}`;
}

export function filterAvailableUsers(params: {
  profiles: PublicProfile[];
  currentUserId: string;
  existingNetworkPeople: NetworkPerson[];
  networkRequests?: NetworkRequest[];
  searchQuery?: string;
}): AvailableDirectoryUser[] {
  const {
    profiles,
    currentUserId,
    existingNetworkPeople,
    networkRequests = [],
    searchQuery = '',
  } = params;

  const linkedIds = new Set(
    existingNetworkPeople
      .map((p) => p.linkedUserId)
      .filter((id): id is string => Boolean(id)),
  );

  const pendingOutgoingByUserId = new Map<string, string>();
  const pendingIncomingByUserId = new Map<string, string>();
  for (const req of networkRequests) {
    if (req.status !== 'pending') continue;
    if (req.senderId === currentUserId) {
      pendingOutgoingByUserId.set(req.receiverId, req.id);
    } else if (req.receiverId === currentUserId) {
      pendingIncomingByUserId.set(req.senderId, req.id);
    }
  }

  const q = searchQuery.trim().toLowerCase();

  return profiles
    .filter((profile) => profile.id !== currentUserId)
    .filter((profile) => {
      if (!q) return true;
      const haystack = `${profile.name} ${profile.roleLabel} ${profile.skills.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    })
    .map((profile) => {
      const isConnected = linkedIds.has(profile.id);
      const outgoingReqId = pendingOutgoingByUserId.get(profile.id) ?? null;
      const incomingReqId = pendingIncomingByUserId.get(profile.id) ?? null;

      let connectionState: DirectoryConnectionState = 'available';
      let pendingRequestId: string | null = null;
      if (isConnected) {
        connectionState = 'connected';
      } else if (outgoingReqId) {
        connectionState = 'pending_outgoing';
        pendingRequestId = outgoingReqId;
      } else if (incomingReqId) {
        connectionState = 'pending_incoming';
        pendingRequestId = incomingReqId;
      }

      return {
        ...profile,
        alreadyInNetwork: isConnected,
        connectionState,
        pendingRequestId,
      };
    })
    .sort((a, b) => {
      const rank = (state: DirectoryConnectionState) =>
        state === 'available' ? 0 : state === 'pending_incoming' ? 1 : state === 'pending_outgoing' ? 2 : 3;
      const diff = rank(a.connectionState) - rank(b.connectionState);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
}

export function validateNetworkAddTarget(params: {
  targetUserId: string;
  targetName: string;
  currentUserId: string;
  existingNetworkPeople: NetworkPerson[];
  networkRequests?: NetworkRequest[];
}): { ok: true } | { ok: false; reason: string } {
  const {
    targetUserId,
    targetName,
    currentUserId,
    existingNetworkPeople,
    networkRequests = [],
  } = params;

  if (!targetUserId.trim()) {
    return { ok: false, reason: 'Only existing TrackFlow users can be added to your Network.' };
  }
  if (targetUserId === currentUserId) {
    return { ok: false, reason: 'You cannot send a connection request to yourself.' };
  }
  const alreadyAdded = existingNetworkPeople.some((p) => p.linkedUserId === targetUserId);
  if (alreadyAdded) {
    return { ok: false, reason: `${targetName} is already in your Network.` };
  }
  const pendingOutgoing = networkRequests.some(
    (r) => r.status === 'pending' && r.senderId === currentUserId && r.receiverId === targetUserId,
  );
  if (pendingOutgoing) {
    return { ok: false, reason: `A connection request to ${targetName} is already pending.` };
  }
  const pendingIncoming = networkRequests.some(
    (r) => r.status === 'pending' && r.senderId === targetUserId && r.receiverId === currentUserId,
  );
  if (pendingIncoming) {
    return { ok: false, reason: `${targetName} already sent you a request. Accept it in Requests.` };
  }
  return { ok: true };
}
