import type {
  NetworkPerson,
  PersonalTask,
  PersonWorkloadSummary,
  ProjectMember,
  ProjectTask,
  PublicProfile,
  TaskPriority,
  WorkloadStatus,
} from '../types/trackflow';

const PCT_PER_ACTIVE_TASK = 15;

export function calculateWorkloadPct(activeTaskCount: number): number {
  const safeCount = Math.max(0, Math.round(activeTaskCount));
  return Math.min(100, safeCount * PCT_PER_ACTIVE_TASK);
}

export function getWorkloadStatus(workloadPct: number): WorkloadStatus {
  if (workloadPct <= 40) return 'free';
  if (workloadPct <= 70) return 'medium';
  return 'busy';
}

export function getWorkloadLabel(status: WorkloadStatus): string {
  if (status === 'free') return 'Free';
  if (status === 'medium') return 'Medium';
  return 'Busy';
}

export function computePersonWorkload(params: {
  person: NetworkPerson;
  allProjectTasks: ProjectTask[];
  publicProfilesById?: Record<string, PublicProfile>;
}): PersonWorkloadSummary {
  const { person, allProjectTasks, publicProfilesById } = params;
  const linkedProfile = person.linkedUserId && publicProfilesById ? publicProfilesById[person.linkedUserId] : undefined;
  const parentTaskIds = new Set<string>();
  for (const t of allProjectTasks) {
    if (t.parentTaskId) parentTaskIds.add(t.parentTaskId);
  }

  const projectTaskCount = allProjectTasks.filter((task) => {
    if (parentTaskIds.has(task.id)) return false;
    if (task.status !== 'todo') return false;
    if (person.linkedUserId && task.assigneeLinkedUserId === person.linkedUserId) return true;
    return (task.assigneeName ?? '').trim().toLowerCase() === person.name.trim().toLowerCase();
  }).length;

  const personalTaskCount = linkedProfile
    ? Math.max(0, linkedProfile.activeTaskCount - projectTaskCount)
    : Math.max(0, person.basePersonalTasks);

  const totalActiveTasks = linkedProfile
    ? Math.max(linkedProfile.activeTaskCount, personalTaskCount + projectTaskCount)
    : personalTaskCount + projectTaskCount;

  const workloadPct = calculateWorkloadPct(totalActiveTasks);
  const workloadStatus = getWorkloadStatus(workloadPct);

  return {
    personId: person.id,
    linkedUserId: person.linkedUserId ?? null,
    isDemo: person.isDemo,
    name: person.name,
    email: person.email ?? null,
    roleLabel: person.roleLabel,
    skills: person.skills,
    personalTaskCount,
    projectTaskCount,
    totalActiveTasks,
    workloadPct,
    workloadStatus,
  };
}

export function computeSelfWorkload(params: {
  userId: string;
  userName: string;
  personalTasks: PersonalTask[];
  allProjectTasks: ProjectTask[];
}): {
  personalActiveCount: number;
  projectActiveCount: number;
  totalActiveTasks: number;
  workloadPct: number;
  workloadStatus: WorkloadStatus;
} {
  const personalParentIds = new Set<string>();
  for (const t of params.personalTasks) {
    if (t.parentTaskId) personalParentIds.add(t.parentTaskId);
  }
  const personalActiveCount = params.personalTasks.filter(
    (t) => !personalParentIds.has(t.id) && t.status === 'active',
  ).length;
  const parentTaskIds = new Set<string>();
  for (const t of params.allProjectTasks) {
    if (t.parentTaskId) parentTaskIds.add(t.parentTaskId);
  }
  const projectActiveCount = params.allProjectTasks.filter(
    (t) =>
      !parentTaskIds.has(t.id) &&
      t.status === 'todo' &&
      (t.assigneeLinkedUserId === params.userId ||
        (t.assigneeName ?? '').trim().toLowerCase() === params.userName.trim().toLowerCase()),
  ).length;
  const totalActiveTasks = personalActiveCount + projectActiveCount;
  const workloadPct = calculateWorkloadPct(totalActiveTasks);
  return {
    personalActiveCount,
    projectActiveCount,
    totalActiveTasks,
    workloadPct,
    workloadStatus: getWorkloadStatus(workloadPct),
  };
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function parseTimeToMinutes(timeStr: string | null | undefined): number {
  if (!timeStr) return Number.MAX_SAFE_INTEGER;
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!match) return Number.MAX_SAFE_INTEGER;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return Number.MAX_SAFE_INTEGER;
  return hh * 60 + mm;
}

export function sortPersonalTasksForDisplay<
  T extends {
    status?: string;
    scheduledTime?: string | null;
    starred?: boolean;
    priority: TaskPriority;
    createdAt?: string;
  },
>(tasks: T[]): T[] {
  return [...tasks].sort((a, b) => {
    const aDone = a.status === 'done' ? 1 : 0;
    const bDone = b.status === 'done' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;

    const aTime = parseTimeToMinutes(a.scheduledTime);
    const bTime = parseTimeToMinutes(b.scheduledTime);
    if (aTime !== bTime) return aTime - bTime;

    const aStar = a.starred ? 0 : 1;
    const bStar = b.starred ? 0 : 1;
    if (aStar !== bStar) return aStar - bStar;

    const aPrio = PRIORITY_RANK[a.priority] ?? 1;
    const bPrio = PRIORITY_RANK[b.priority] ?? 1;
    if (aPrio !== bPrio) return aPrio - bPrio;

    return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  });
}

export interface AssigneeCandidate {
  memberId: string;
  name: string;
  roleTitle: string;
  skills: string[];
  linkedUserId?: string | null;
  workloadPct: number;
  workloadStatus: WorkloadStatus;
}

export function pickBestAssigneeByWorkload(params: {
  roleTag: string;
  taskTitle: string;
  candidates: AssigneeCandidate[];
  pendingAssignmentsCount?: Record<string, number>;
}): AssigneeCandidate | null {
  const { roleTag, taskTitle, candidates, pendingAssignmentsCount = {} } = params;
  if (candidates.length === 0) return null;

  const targetText = `${roleTag} ${taskTitle}`.toLowerCase();
  const targetTokens = targetText
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);

  const scored = candidates.map((c) => {
    const effectiveLoadPct = Math.min(100, c.workloadPct + (pendingAssignmentsCount[c.memberId] ?? 0) * PCT_PER_ACTIVE_TASK);
    const effectiveStatus = getWorkloadStatus(effectiveLoadPct);

    const roleAndSkills = `${c.roleTitle} ${c.skills.join(' ')}`.toLowerCase();
    let roleMatch = 0;
    for (const token of targetTokens) {
      if (roleAndSkills.includes(token)) {
        roleMatch += 1;
      }
    }
    if (roleTag.toLowerCase().includes('ux') && roleAndSkills.includes('ux')) roleMatch += 3;
    if (roleTag.toLowerCase().includes('design') && (roleAndSkills.includes('design') || roleAndSkills.includes('ux'))) roleMatch += 3;
    if ((roleTag.toLowerCase().includes('code') || roleTag.toLowerCase().includes('dev')) && (roleAndSkills.includes('code') || roleAndSkills.includes('dev') || roleAndSkills.includes('react') || roleAndSkills.includes('backend') || roleAndSkills.includes('frontend'))) {
      roleMatch += 3;
    }
    if (roleTag.toLowerCase().includes('manager') && roleAndSkills.includes('manager')) roleMatch += 3;

    // Lower workload tier gets top preference (Free = 0, Medium = 1, Busy = 2)
    const statusTier = effectiveStatus === 'free' ? 0 : effectiveStatus === 'medium' ? 1 : 2;
    return {
      candidate: {
        ...c,
        workloadPct: effectiveLoadPct,
        workloadStatus: effectiveStatus,
      },
      statusTier,
      effectiveLoadPct,
      roleMatch,
    };
  });

  scored.sort((a, b) => {
    // Strictly prefer Free (0-40%) before Medium (41-70%) before Busy (71%+)
    if (a.statusTier !== b.statusTier) return a.statusTier - b.statusTier;
    // Within same workload tier (or overall lower workload), reward role match if close, otherwise lower workload
    if (a.roleMatch !== b.roleMatch && Math.abs(a.effectiveLoadPct - b.effectiveLoadPct) <= 20) {
      return b.roleMatch - a.roleMatch;
    }
    if (a.effectiveLoadPct !== b.effectiveLoadPct) return a.effectiveLoadPct - b.effectiveLoadPct;
    return b.roleMatch - a.roleMatch;
  });

  return scored[0]?.candidate ?? null;
}

export function buildProjectCandidates(params: {
  members: ProjectMember[];
  networkSummaries: PersonWorkloadSummary[];
  selfSummary?: {
    userId: string;
    workloadPct: number;
    workloadStatus: WorkloadStatus;
  };
}): AssigneeCandidate[] {
  const { members, networkSummaries, selfSummary } = params;
  return members.map((m) => {
    if (selfSummary && m.linkedUserId === selfSummary.userId) {
      return {
        memberId: m.id,
        name: m.name,
        roleTitle: m.roleTitle,
        skills: m.skills,
        linkedUserId: m.linkedUserId ?? null,
        workloadPct: selfSummary.workloadPct,
        workloadStatus: selfSummary.workloadStatus,
      };
    }
    const net =
      networkSummaries.find((p) => p.personId === m.networkPersonId) ||
      networkSummaries.find((p) => p.name.toLowerCase() === m.name.toLowerCase());

    const workloadPct = net ? net.workloadPct : 15;
    return {
      memberId: m.id,
      name: m.name,
      roleTitle: m.roleTitle,
      skills: m.skills,
      linkedUserId: m.linkedUserId ?? null,
      workloadPct,
      workloadStatus: getWorkloadStatus(workloadPct),
    };
  });
}
