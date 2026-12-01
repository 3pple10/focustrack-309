export type TaskPriority = 'high' | 'medium' | 'low';
export type PersonalTaskStatus = 'active' | 'done';
export type PersonalTaskSource = 'organizer' | 'quick_capture' | 'manual';
export type ProjectTaskStatus = 'todo' | 'submitted' | 'done';
export type TaskDepth = 0 | 1 | 2;
export type WorkloadStatus = 'free' | 'medium' | 'busy';
export type SpeechLanguage = 'en-US' | 'bn-BD' | 'hi-IN';

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  photoUrl?: string | null;
  age?: number | null;
  gender?: string | null;
  roleLabel?: string;
  skills?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicProfile {
  id: string;
  name: string;
  roleLabel: string;
  skills: string[];
  activeTaskCount: number;
  workloadPct: number;
  workloadStatus: WorkloadStatus;
  isDiscoverable: boolean;
  updatedAt: string;
}

export interface PersonalTask {
  id: string;
  userId: string;
  title: string;
  notes: string;
  scheduledTime: string | null;
  scheduledDate: string | null;
  priority: TaskPriority;
  starred: boolean;
  alarmTime: string | null;
  alarmTriggered: boolean;
  status: PersonalTaskStatus;
  source: PersonalTaskSource;
  parentTaskId?: string | null;
  depth?: TaskDepth;
  createdAt: string;
  updatedAt: string;
}

export type NetworkRequestStatus = 'pending' | 'accepted' | 'declined';

export interface NetworkPerson {
  id: string;
  ownerId: string;
  name: string;
  email?: string | null;
  roleLabel: string;
  skills: string[];
  basePersonalTasks: number;
  linkedUserId?: string | null;
  connectionRequestId?: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkRequest {
  id: string;
  senderId: string;
  senderName: string;
  senderRoleLabel: string;
  senderSkills: string[];
  receiverId: string;
  receiverName: string;
  receiverRoleLabel: string;
  receiverSkills: string[];
  participantIds: string[];
  status: NetworkRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DirectMessage {
  id: string;
  conversationId: string;
  participantIds: string[];
  senderId: string;
  senderName: string;
  recipientId: string;
  text: string;
  createdAt: string;
}

export interface PersonWorkloadSummary {
  personId: string;
  linkedUserId?: string | null;
  isDemo?: boolean;
  name: string;
  email?: string | null;
  roleLabel: string;
  skills: string[];
  personalTaskCount: number;
  projectTaskCount: number;
  totalActiveTasks: number;
  workloadPct: number;
  workloadStatus: WorkloadStatus;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  adminId: string;
  adminName: string;
  memberIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMember {
  id: string;
  projectId: string;
  adminId: string;
  memberIds: string[];
  networkPersonId?: string | null;
  linkedUserId?: string | null;
  name: string;
  email?: string | null;
  roleTitle: string;
  skills: string[];
  isProjectAdmin: boolean;
  createdAt: string;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  adminId: string;
  memberIds: string[];
  title: string;
  description: string;
  roleTag?: string | null;
  priority: TaskPriority;
  dueDate?: string | null;
  dependsOnTaskIds?: string[];
  parentTaskId?: string | null;
  depth?: TaskDepth;
  assigneeMemberId?: string | null;
  assigneeName?: string | null;
  assigneeLinkedUserId?: string | null;
  status: ProjectTaskStatus;
  submittedById?: string | null;
  submittedByName?: string | null;
  submittedAt?: string | null;
  acceptedById?: string | null;
  acceptedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InitialProjectTaskDraft {
  tempId: string;
  parentTempId: string | null;
  depth: TaskDepth;
  title: string;
  description: string;
  roleTag?: string;
  priority: TaskPriority;
  dueDate?: string | null;
}

export interface InitialPersonalTaskDraft {
  tempId: string;
  parentTempId: string | null;
  depth: TaskDepth;
  title: string;
  notes?: string;
  scheduledTime?: string | null;
  priority: TaskPriority;
  starred?: boolean;
  alarmTime?: string | null;
}

export type ProjectInviteStatus = 'pending' | 'accepted' | 'declined';

export interface ProjectInvite {
  id: string;
  projectId: string;
  projectName: string;
  projectDescription: string;
  adminId: string;
  adminName: string;
  inviteeId: string;
  inviteeName: string;
  inviteeRoleTitle: string;
  inviteeSkills: string[];
  networkPersonId?: string | null;
  participantIds: string[];
  status: ProjectInviteStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMessage {
  id: string;
  projectId: string;
  adminId: string;
  memberIds: string[];
  senderId: string;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface AiOrganizedTaskDraft {
  id: string;
  title: string;
  scheduledTime: string | null;
  priority: TaskPriority;
  starred: boolean;
  alarmTime: string | null;
  notes: string;
  parentDraftId?: string | null;
  depth?: TaskDepth;
}

export interface AiProjectTaskDraft {
  id: string;
  title: string;
  description: string;
  roleTag: string;
  priority: TaskPriority;
  dueDate?: string | null;
  dependsOnTitles?: string[];
  parentTitle?: string | null;
  depth?: TaskDepth;
  assigneeMemberId: string | null;
  assigneeName: string | null;
  assigneeWorkloadPct: number;
  assigneeWorkloadStatus: WorkloadStatus;
  reason: string;
}

export interface ProjectAiConversationSummary {
  projectGoal: string;
  recentTopic: string;
  decisionsAndPreferences: string;
  lastCreatedTaskTitles: string[];
  turnCount: number;
  updatedAt: string;
}

