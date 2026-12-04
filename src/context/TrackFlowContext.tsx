import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { toast } from 'sonner';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import {
  createDemoInvitedProjectBundle,
  createDemoWorkspaceSeed,
} from '../data/demoSeed';
import type {
  AiOrganizedTaskDraft,
  AiProjectTaskDraft,
  DirectMessage,
  InitialPersonalTaskDraft,
  InitialProjectTaskDraft,
  NetworkPerson,
  NetworkRequest,
  PersonalTask,
  PersonalTaskSource,
  PersonWorkloadSummary,
  Project,
  ProjectInvite,
  ProjectMember,
  ProjectMessage,
  ProjectTask,
  PublicProfile,
  TaskDepth,
  TaskPriority,
  UserAccount,
  WorkloadStatus,
} from '../types/trackflow';
import {
  computePersonWorkload,
  computeSelfWorkload,
} from '../utils/workload';
import { buildConversationId, validateNetworkAddTarget } from '../utils/networkDirectory';
import {
  buildProjectInviteId,
  canUserCompleteProjectTask,
  canUserSubmitProjectTask,
} from '../utils/projectPermissions';
import {
  analyzeProjectTasksGTD,
  collectDescendantTaskIds,
  computeParentAutoRollups,
  getTaskDepth,
  MAX_TASK_DEPTH,
  sanitizeProjectTaskDependencies,
  type ParentRollupPatch,
} from '../utils/gtd';
import {
  collectPersonalDescendantIds,
  computePersonalParentAutoUpdates,
  getPersonalTaskDepth,
  organizePersonalTasksHierarchy,
  type PersonalTaskMeta,
} from '../utils/personalHierarchy';

function applyParentRollupDemo(
  task: ProjectTask,
  patch: ParentRollupPatch | undefined,
  adminId: string,
  nowIso: string,
): ProjectTask {
  if (!patch) return task;
  const statusChanged = task.status !== patch.nextStatus;
  return {
    ...task,
    status: patch.nextStatus,
    dueDate: patch.nextDueDate,
    ...(patch.clearAssignee
      ? { assigneeMemberId: null, assigneeName: null, assigneeLinkedUserId: null }
      : {}),
    ...(statusChanged
      ? {
          acceptedById: patch.nextStatus === 'done' ? adminId : null,
          acceptedAt: patch.nextStatus === 'done' ? nowIso : null,
        }
      : {}),
    updatedAt: nowIso,
  };
}

function buildParentRollupFirestoreUpdate(
  existingTask: ProjectTask | undefined,
  patch: ParentRollupPatch,
  adminId: string,
  nowIso: string,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    status: patch.nextStatus,
    dueDate: patch.nextDueDate,
    updatedAt: serverTimestamp(),
  };
  if (patch.clearAssignee) {
    payload.assigneeMemberId = null;
    payload.assigneeName = null;
    payload.assigneeLinkedUserId = null;
  }
  if (!existingTask || existingTask.status !== patch.nextStatus) {
    payload.acceptedById = patch.nextStatus === 'done' ? adminId : null;
    payload.acceptedAt = patch.nextStatus === 'done' ? nowIso : null;
  }
  return payload;
}

export type AppMode = 'loading' | 'unauthenticated' | 'firebase' | 'demo';

interface TrackFlowContextValue {
  mode: AppMode;
  authError: string | null;
  darkMode: boolean;
  toggleDarkMode: () => void;
  currentUser: UserAccount | null;
  personalTasks: PersonalTask[];
  sortedPersonalTasks: PersonalTask[];
  personalTaskMetaById: Record<string, PersonalTaskMeta>;
  networkPeople: NetworkPerson[];
  networkWorkloads: PersonWorkloadSummary[];
  networkRequests: NetworkRequest[];
  incomingNetworkRequests: NetworkRequest[];
  outgoingNetworkRequests: NetworkRequest[];
  directMessages: DirectMessage[];
  publicProfiles: PublicProfile[];
  selfWorkload: {
    personalActiveCount: number;
    projectActiveCount: number;
    totalActiveTasks: number;
    workloadPct: number;
    workloadStatus: WorkloadStatus;
  };
  projects: Project[];
  projectInvites: ProjectInvite[];
  incomingProjectInvites: ProjectInvite[];
  outgoingProjectInvites: ProjectInvite[];
  projectMembersByProject: Record<string, ProjectMember[]>;
  projectTasksByProject: Record<string, ProjectTask[]>;
  projectMessagesByProject: Record<string, ProjectMessage[]>;
  signInWithGoogle: () => Promise<void>;
  enterDemoMode: () => void;
  signOut: () => Promise<void>;
  // Personal tasks (Features 1 & 2)
  savePersonalTaskDrafts: (drafts: AiOrganizedTaskDraft[], source: PersonalTaskSource) => Promise<void>;
  addManualPersonalTask: (input: {
    title: string;
    scheduledTime?: string | null;
    priority?: TaskPriority;
    starred?: boolean;
    alarmTime?: string | null;
    notes?: string;
    parentTaskId?: string | null;
    depth?: TaskDepth;
  }) => Promise<void>;
  addManualPersonalTaskTree: (
    drafts: InitialPersonalTaskDraft[],
    existingParentTaskId?: string | null,
  ) => Promise<void>;
  togglePersonalTaskDone: (taskId: string) => Promise<void>;
  togglePersonalTaskStar: (taskId: string) => Promise<void>;
  updatePersonalTaskAlarm: (taskId: string, alarmTime: string | null) => Promise<void>;
  deletePersonalTask: (taskId: string) => Promise<void>;
  // Network (Feature 4 - existing users, connection requests & direct messaging)
  findRegisteredUserByEmail: (email: string) => Promise<{
    userId: string;
    name: string;
    email: string;
    roleLabel: string;
    skills: string[];
    activeTaskCount: number;
  } | null>;
  sendNetworkRequest: (user: {
    userId: string;
    name: string;
    email?: string | null;
    roleLabel?: string;
    skills?: string[];
  }) => Promise<void>;
  acceptNetworkRequest: (requestId: string) => Promise<void>;
  declineNetworkRequest: (requestId: string) => Promise<void>;
  cancelNetworkRequest: (requestId: string) => Promise<void>;
  removeNetworkPerson: (personId: string) => Promise<void>;
  sendDirectMessage: (recipientUserId: string, text: string) => Promise<void>;
  // Profile
  updateProfile: (input: {
    name: string;
    age?: number | null;
    gender?: string | null;
    roleLabel?: string;
    skills?: string[];
  }) => Promise<void>;
  // Projects (Feature 3)
  createProject: (input: {
    name: string;
    description: string;
    initialNetworkMemberIds?: string[];
    initialTasks?: InitialProjectTaskDraft[];
  }) => Promise<string>;
  deleteProject: (projectId: string) => Promise<void>;
  sendProjectInvite: (projectId: string, person: NetworkPerson, roleTitle?: string) => Promise<void>;
  acceptProjectInvite: (inviteId: string) => Promise<void>;
  declineProjectInvite: (inviteId: string) => Promise<void>;
  cancelProjectInvite: (inviteId: string) => Promise<void>;
  removeProjectMember: (projectId: string, memberId: string) => Promise<void>;
  addProjectTaskManual: (
    projectId: string,
    input: {
      title: string;
      description?: string;
      roleTag?: string;
      priority?: TaskPriority;
      dueDate?: string | null;
      dependsOnTaskIds?: string[];
      parentTaskId?: string | null;
      assigneeMemberId?: string | null;
    },
  ) => Promise<void>;
  confirmProjectTaskDrafts: (projectId: string, drafts: AiProjectTaskDraft[]) => Promise<void>;
  updateProjectTask: (
    projectId: string,
    taskId: string,
    patch: Partial<
      Pick<
        ProjectTask,
        | 'title'
        | 'description'
        | 'priority'
        | 'dueDate'
        | 'dependsOnTaskIds'
        | 'status'
        | 'assigneeMemberId'
        | 'assigneeName'
        | 'assigneeLinkedUserId'
        | 'submittedById'
        | 'submittedByName'
        | 'submittedAt'
        | 'acceptedById'
        | 'acceptedAt'
      >
    >,
  ) => Promise<void>;
  submitProjectTask: (projectId: string, taskId: string) => Promise<void>;
  acceptProjectTask: (projectId: string, taskId: string) => Promise<void>;
  returnProjectTaskToTodo: (projectId: string, taskId: string) => Promise<void>;
  completeProjectTask: (projectId: string, taskId: string) => Promise<void>;
  deleteProjectTask: (projectId: string, taskId: string) => Promise<void>;
  sendProjectMessage: (projectId: string, text: string) => Promise<void>;
}

const TrackFlowContext = createContext<TrackFlowContextValue | null>(null);

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

async function hashEmail(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return normalized.replace(/[^a-z0-9]/g, '_');
}

function playAlarmChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.08, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // Browser blocked autoplay audio without interaction
  }
}

export function TrackFlowProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<AppMode>('loading');
  const [authError, setAuthError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('trackflow_theme') === 'dark';
  });

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [personalTasks, setPersonalTasks] = useState<PersonalTask[]>([]);
  const [networkPeople, setNetworkPeople] = useState<NetworkPerson[]>([]);
  const [networkRequests, setNetworkRequests] = useState<NetworkRequest[]>([]);
  const [directMessages, setDirectMessages] = useState<DirectMessage[]>([]);
  const [publicProfilesById, setPublicProfilesById] = useState<Record<string, PublicProfile>>({});
  const [demoEmailByUid, setDemoEmailByUid] = useState<Record<string, string>>({});
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectInvites, setProjectInvites] = useState<ProjectInvite[]>([]);
  const [projectMembersByProject, setProjectMembersByProject] = useState<Record<string, ProjectMember[]>>({});
  const [projectTasksByProject, setProjectTasksByProject] = useState<Record<string, ProjectTask[]>>({});
  const [projectMessagesByProject, setProjectMessagesByProject] = useState<Record<string, ProjectMessage[]>>({});

  const lastSyncedWorkloadRef = useRef<string>('');
  const lastSyncedInviteKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('trackflow_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('trackflow_theme', 'light');
    }
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  // Validate Firestore connection at boot
  useEffect(() => {
    void testConnection();
  }, []);

  const bootstrapFirebaseUser = useCallback(async (fbUser: FirebaseUser) => {
    const uid = fbUser.uid;
    const email = fbUser.email ?? '';
    const displayName = fbUser.displayName?.trim() || email.split('@')[0] || 'TrackFlow User';
    const safePhotoUrl = fbUser.photoURL && fbUser.photoURL.length <= 500 ? fbUser.photoURL : null;
    const userRef = doc(db, 'users', uid);

    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }

    if (!userSnap.exists()) {
      try {
        await setDoc(userRef, {
          name: displayName.slice(0, 100),
          email: email.slice(0, 254),
          photoUrl: safePhotoUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
      }
    }

    const publicRef = doc(db, 'publicProfiles', uid);
    let pubSnap;
    try {
      pubSnap = await getDoc(publicRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `publicProfiles/${uid}`);
    }

    if (!pubSnap.exists()) {
      try {
        await setDoc(publicRef, {
          name: displayName.slice(0, 100),
          roleLabel: 'Member',
          skills: [],
          activeTaskCount: 0,
          workloadPct: 0,
          workloadStatus: 'free',
          isDiscoverable: true,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `publicProfiles/${uid}`);
      }
    }

    if (email) {
      const emailHash = await hashEmail(email);
      try {
        await setDoc(doc(db, 'emailDirectory', emailHash), {
          userId: uid,
          name: displayName.slice(0, 100),
          roleLabel: 'Member',
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `emailDirectory/${emailHash}`);
      }
    }
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        setPersonalTasks([]);
        setNetworkPeople([]);
        setNetworkRequests([]);
        setDirectMessages([]);
        setProjects([]);
        setProjectInvites([]);
        setProjectMembersByProject({});
        setProjectTasksByProject({});
        setProjectMessagesByProject({});
        setMode((prev) => (prev === 'demo' ? 'demo' : 'unauthenticated'));
        return;
      }

      if (!fbUser.emailVerified) {
        setAuthError('Please sign in with a verified Google account.');
        setMode('unauthenticated');
        return;
      }

      setAuthError(null);
      try {
        await bootstrapFirebaseUser(fbUser);
        const nowIso = new Date().toISOString();
        setCurrentUser({
          id: fbUser.uid,
          name: fbUser.displayName?.trim() || fbUser.email?.split('@')[0] || 'User',
          email: fbUser.email ?? '',
          photoUrl: fbUser.photoURL ?? null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        setMode('firebase');
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to initialize your TrackFlow workspace.');
        setMode('unauthenticated');
      }
    });

    return () => unsub();
  }, [bootstrapFirebaseUser]);

  // Real-time Firestore listeners (only active in authenticated Firebase mode)
  useEffect(() => {
    if (mode !== 'firebase' || !currentUser?.id) return;
    const uid = currentUser.id;

    const unsubs: Unsubscribe[] = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  name: typeof data.name === 'string' && data.name.trim() ? data.name : prev.name,
                  age: typeof data.age === 'number' ? data.age : null,
                  gender: typeof data.gender === 'string' && data.gender.trim() ? data.gender : null,
                  roleLabel: typeof data.roleLabel === 'string' ? data.roleLabel : prev.roleLabel ?? 'Member',
                  skills: Array.isArray(data.skills) ? data.skills.map(String) : prev.skills ?? [],
                }
              : prev,
          );
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'personalTasks'), where('userId', '==', uid)),
        (snap) => {
          const items: PersonalTask[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId ?? uid),
              title: String(data.title ?? ''),
              notes: String(data.notes ?? ''),
              scheduledTime: data.scheduledTime ? String(data.scheduledTime) : null,
              scheduledDate: data.scheduledDate ? String(data.scheduledDate) : null,
              priority: (data.priority as TaskPriority) || 'medium',
              starred: Boolean(data.starred),
              alarmTime: data.alarmTime ? String(data.alarmTime) : null,
              alarmTriggered: Boolean(data.alarmTriggered),
              status: data.status === 'done' ? 'done' : 'active',
              source: (data.source as PersonalTask['source']) || 'manual',
              parentTaskId: data.parentTaskId ? String(data.parentTaskId) : null,
              depth:
                data.depth === 2
                  ? 2
                  : data.depth === 1
                  ? 1
                  : data.parentTaskId
                  ? 1
                  : 0,
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          setPersonalTasks(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'personalTasks'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'networkPeople'), where('ownerId', '==', uid)),
        (snap) => {
          const people: NetworkPerson[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              ownerId: String(data.ownerId ?? uid),
              name: String(data.name ?? ''),
              email: data.email ? String(data.email) : null,
              roleLabel: String(data.roleLabel ?? 'Member'),
              skills: Array.isArray(data.skills) ? data.skills.map(String) : [],
              basePersonalTasks: typeof data.basePersonalTasks === 'number' ? data.basePersonalTasks : 1,
              linkedUserId: data.linkedUserId ? String(data.linkedUserId) : null,
              isDemo: Boolean(data.isDemo),
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          setNetworkPeople(people);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'networkPeople'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'publicProfiles'), where('isDiscoverable', '==', true)),
        (snap) => {
          const map: Record<string, PublicProfile> = {};
          for (const d of snap.docs) {
            const data = d.data();
            map[d.id] = {
              id: d.id,
              name: String(data.name ?? ''),
              roleLabel: String(data.roleLabel ?? 'Member'),
              skills: Array.isArray(data.skills) ? data.skills.map(String) : [],
              activeTaskCount: typeof data.activeTaskCount === 'number' ? data.activeTaskCount : 0,
              workloadPct: typeof data.workloadPct === 'number' ? data.workloadPct : 0,
              workloadStatus: (data.workloadStatus as WorkloadStatus) || 'free',
              isDiscoverable: Boolean(data.isDiscoverable),
              updatedAt: toIsoString(data.updatedAt),
            };
          }
          setPublicProfilesById(map);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'projects'), where('memberIds', 'array-contains', uid)),
        (snap) => {
          const list: Project[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: String(data.name ?? ''),
              description: String(data.description ?? ''),
              adminId: String(data.adminId ?? ''),
              adminName: String(data.adminName ?? ''),
              memberIds: Array.isArray(data.memberIds) ? data.memberIds.map(String) : [],
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setProjects(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'projects'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'networkRequests'), where('participantIds', 'array-contains', uid)),
        (snap) => {
          const list: NetworkRequest[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              senderId: String(data.senderId ?? ''),
              senderName: String(data.senderName ?? ''),
              senderRoleLabel: String(data.senderRoleLabel ?? 'Member'),
              senderSkills: Array.isArray(data.senderSkills) ? data.senderSkills.map(String) : [],
              receiverId: String(data.receiverId ?? ''),
              receiverName: String(data.receiverName ?? ''),
              receiverRoleLabel: String(data.receiverRoleLabel ?? 'Member'),
              receiverSkills: Array.isArray(data.receiverSkills) ? data.receiverSkills.map(String) : [],
              participantIds: Array.isArray(data.participantIds) ? data.participantIds.map(String) : [],
              status:
                data.status === 'accepted'
                  ? 'accepted'
                  : data.status === 'declined'
                  ? 'declined'
                  : 'pending',
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setNetworkRequests(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'networkRequests'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'directMessages'), where('participantIds', 'array-contains', uid)),
        (snap) => {
          const list: DirectMessage[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              conversationId: String(data.conversationId ?? ''),
              participantIds: Array.isArray(data.participantIds) ? data.participantIds.map(String) : [],
              senderId: String(data.senderId ?? ''),
              senderName: String(data.senderName ?? ''),
              recipientId: String(data.recipientId ?? ''),
              text: String(data.text ?? ''),
              createdAt: toIsoString(data.createdAt),
            };
          });
          list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          setDirectMessages(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'directMessages'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'projectInvites'), where('participantIds', 'array-contains', uid)),
        (snap) => {
          const list: ProjectInvite[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              projectId: String(data.projectId ?? ''),
              projectName: String(data.projectName ?? ''),
              projectDescription: String(data.projectDescription ?? ''),
              adminId: String(data.adminId ?? ''),
              adminName: String(data.adminName ?? ''),
              inviteeId: String(data.inviteeId ?? ''),
              inviteeName: String(data.inviteeName ?? ''),
              inviteeRoleTitle: String(data.inviteeRoleTitle ?? 'Member'),
              inviteeSkills: Array.isArray(data.inviteeSkills) ? data.inviteeSkills.map(String) : [],
              networkPersonId: data.networkPersonId ? String(data.networkPersonId) : null,
              participantIds: Array.isArray(data.participantIds) ? data.participantIds.map(String) : [],
              status:
                data.status === 'accepted'
                  ? 'accepted'
                  : data.status === 'declined'
                  ? 'declined'
                  : 'pending',
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            };
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setProjectInvites(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'projectInvites'),
      ),
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [mode, currentUser?.id]);

  // Attach real-time subcollection listeners for each active project
  const projectIdsKey = useMemo(() => projects.map((p) => p.id).sort().join(','), [projects]);

  useEffect(() => {
    if (mode !== 'firebase' || !currentUser?.id || projects.length === 0) {
      if (mode === 'firebase') {
        setProjectMembersByProject({});
        setProjectTasksByProject({});
        setProjectMessagesByProject({});
      }
      return;
    }

    const uid = currentUser.id;
    const unsubs: Unsubscribe[] = [];

    for (const proj of projects) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'projects', proj.id, 'members'), where('memberIds', 'array-contains', uid)),
          (snap) => {
            const members: ProjectMember[] = snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                projectId: proj.id,
                adminId: String(data.adminId ?? proj.adminId),
                memberIds: Array.isArray(data.memberIds) ? data.memberIds.map(String) : proj.memberIds,
                networkPersonId: data.networkPersonId ? String(data.networkPersonId) : null,
                linkedUserId: data.linkedUserId ? String(data.linkedUserId) : null,
                name: String(data.name ?? ''),
                email: data.email ? String(data.email) : null,
                roleTitle: String(data.roleTitle ?? 'Member'),
                skills: Array.isArray(data.skills) ? data.skills.map(String) : [],
                isProjectAdmin: Boolean(data.isProjectAdmin),
                createdAt: toIsoString(data.createdAt),
              };
            });
            setProjectMembersByProject((prev) => ({ ...prev, [proj.id]: members }));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `projects/${proj.id}/members`),
        ),
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'projects', proj.id, 'tasks'), where('memberIds', 'array-contains', uid)),
          (snap) => {
            const tasks: ProjectTask[] = snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                projectId: proj.id,
                adminId: String(data.adminId ?? proj.adminId),
                memberIds: Array.isArray(data.memberIds) ? data.memberIds.map(String) : proj.memberIds,
                title: String(data.title ?? ''),
                description: String(data.description ?? ''),
                roleTag: data.roleTag ? String(data.roleTag) : null,
                priority: (data.priority as TaskPriority) || 'medium',
                dueDate: data.dueDate ? String(data.dueDate) : null,
                dependsOnTaskIds: Array.isArray(data.dependsOnTaskIds)
                  ? data.dependsOnTaskIds.map(String)
                  : [],
                parentTaskId: data.parentTaskId ? String(data.parentTaskId) : null,
                depth:
                  data.depth === 2
                    ? 2
                    : data.depth === 1
                    ? 1
                    : data.parentTaskId
                    ? 1
                    : 0,
                assigneeMemberId: data.assigneeMemberId ? String(data.assigneeMemberId) : null,
                assigneeName: data.assigneeName ? String(data.assigneeName) : null,
                assigneeLinkedUserId: data.assigneeLinkedUserId ? String(data.assigneeLinkedUserId) : null,
                status:
                  data.status === 'done'
                    ? 'done'
                    : data.status === 'submitted'
                    ? 'submitted'
                    : 'todo',
                submittedById: data.submittedById ? String(data.submittedById) : null,
                submittedByName: data.submittedByName ? String(data.submittedByName) : null,
                submittedAt: data.submittedAt ? String(data.submittedAt) : null,
                acceptedById: data.acceptedById ? String(data.acceptedById) : null,
                acceptedAt: data.acceptedAt ? String(data.acceptedAt) : null,
                createdAt: toIsoString(data.createdAt),
                updatedAt: toIsoString(data.updatedAt),
              };
            });
            tasks.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
            setProjectTasksByProject((prev) => ({ ...prev, [proj.id]: tasks }));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `projects/${proj.id}/tasks`),
        ),
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'projects', proj.id, 'messages'), where('memberIds', 'array-contains', uid)),
          (snap) => {
            const msgs: ProjectMessage[] = snap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                projectId: proj.id,
                adminId: String(data.adminId ?? proj.adminId),
                memberIds: Array.isArray(data.memberIds) ? data.memberIds.map(String) : proj.memberIds,
                senderId: String(data.senderId ?? ''),
                senderName: String(data.senderName ?? ''),
                text: String(data.text ?? ''),
                createdAt: toIsoString(data.createdAt),
              };
            });
            msgs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
            setProjectMessagesByProject((prev) => ({ ...prev, [proj.id]: msgs }));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `projects/${proj.id}/messages`),
        ),
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [mode, currentUser?.id, projectIdsKey]);

  const allProjectTasks = useMemo(
    () => Object.values(projectTasksByProject).flat(),
    [projectTasksByProject],
  );

  const { sortedTasks: sortedPersonalTasks, metaById: personalTaskMetaById } = useMemo(
    () => organizePersonalTasksHierarchy(personalTasks),
    [personalTasks],
  );

  const publicProfiles = useMemo(
    () => Object.values(publicProfilesById),
    [publicProfilesById],
  );

  const incomingNetworkRequests = useMemo(
    () => networkRequests.filter((r) => r.status === 'pending' && r.receiverId === currentUser?.id),
    [networkRequests, currentUser?.id],
  );

  const outgoingNetworkRequests = useMemo(
    () => networkRequests.filter((r) => r.status === 'pending' && r.senderId === currentUser?.id),
    [networkRequests, currentUser?.id],
  );

  const incomingProjectInvites = useMemo(
    () => projectInvites.filter((inv) => inv.status === 'pending' && inv.inviteeId === currentUser?.id),
    [projectInvites, currentUser?.id],
  );

  const outgoingProjectInvites = useMemo(
    () => projectInvites.filter((inv) => inv.status === 'pending' && inv.adminId === currentUser?.id),
    [projectInvites, currentUser?.id],
  );

  // Admin sync: when an invited teammate accepts a project invite, propagate their UID to existing subcollection docs
  useEffect(() => {
    if (mode !== 'firebase' || !currentUser?.id) return;
    const uid = currentUser.id;
    const acceptedForAdmin = projectInvites.filter(
      (inv) => inv.adminId === uid && inv.status === 'accepted',
    );
    if (acceptedForAdmin.length === 0) return;

    for (const inv of acceptedForAdmin) {
      const proj = projects.find((p) => p.id === inv.projectId && p.adminId === uid);
      if (!proj) continue;
      const members = projectMembersByProject[proj.id] ?? [];
      const tasks = projectTasksByProject[proj.id] ?? [];
      const messages = projectMessagesByProject[proj.id] ?? [];

      const needsProjectUpdate = !proj.memberIds.includes(inv.inviteeId);
      const staleMembers = members.filter((m) => !m.memberIds.includes(inv.inviteeId));
      const staleTasks = tasks.filter((t) => !t.memberIds.includes(inv.inviteeId));
      const staleMessages = messages.filter((msg) => !msg.memberIds.includes(inv.inviteeId));

      if (!needsProjectUpdate && staleMembers.length === 0 && staleTasks.length === 0 && staleMessages.length === 0) {
        continue;
      }

      const syncKey = `${inv.id}:${proj.memberIds.length}:${staleMembers.length}:${staleTasks.length}:${staleMessages.length}`;
      if (lastSyncedInviteKeysRef.current.has(syncKey)) continue;
      lastSyncedInviteKeysRef.current.add(syncKey);

      const nextMemberIds = Array.from(new Set([...proj.memberIds, inv.inviteeId])).slice(0, 25);
      const batch = writeBatch(db);
      if (needsProjectUpdate) {
        batch.update(doc(db, 'projects', proj.id), {
          memberIds: nextMemberIds,
          updatedAt: serverTimestamp(),
        });
      }
      staleMembers.forEach((m) => {
        batch.update(doc(db, 'projects', proj.id, 'members', m.id), { memberIds: nextMemberIds });
      });
      staleTasks.forEach((t) => {
        batch.update(doc(db, 'projects', proj.id, 'tasks', t.id), {
          memberIds: nextMemberIds,
          updatedAt: serverTimestamp(),
        });
      });
      staleMessages.forEach((msg) => {
        batch.update(doc(db, 'projects', proj.id, 'messages', msg.id), { memberIds: nextMemberIds });
      });
      void batch.commit().catch(() => {
        lastSyncedInviteKeysRef.current.delete(syncKey);
      });
    }
  }, [
    currentUser?.id,
    mode,
    projectInvites,
    projectMembersByProject,
    projectMessagesByProject,
    projectTasksByProject,
    projects,
  ]);

  const networkWorkloads = useMemo(() => {
    return networkPeople.map((person) =>
      computePersonWorkload({
        person,
        allProjectTasks,
        publicProfilesById,
      }),
    );
  }, [networkPeople, allProjectTasks, publicProfilesById]);

  const selfWorkload = useMemo(() => {
    if (!currentUser) {
      return {
        personalActiveCount: 0,
        projectActiveCount: 0,
        totalActiveTasks: 0,
        workloadPct: 0,
        workloadStatus: 'free' as WorkloadStatus,
      };
    }
    return computeSelfWorkload({
      userId: currentUser.id,
      userName: currentUser.name,
      personalTasks,
      allProjectTasks,
    });
  }, [currentUser, personalTasks, allProjectTasks]);

  // Publish live self workload to publicProfiles/{uid}
  useEffect(() => {
    if (mode !== 'firebase' || !currentUser?.id) return;
    const key = `${selfWorkload.totalActiveTasks}:${selfWorkload.workloadPct}:${selfWorkload.workloadStatus}`;
    if (lastSyncedWorkloadRef.current === key) return;

    const timer = setTimeout(async () => {
      try {
        await updateDoc(doc(db, 'publicProfiles', currentUser.id), {
          activeTaskCount: selfWorkload.totalActiveTasks,
          workloadPct: selfWorkload.workloadPct,
          workloadStatus: selfWorkload.workloadStatus,
          updatedAt: serverTimestamp(),
        });
        lastSyncedWorkloadRef.current = key;
      } catch {
        // Ignore transient sync error during teardown
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [mode, currentUser?.id, selfWorkload]);

  // Real-time Alarm Watcher (checks every 10s)
  useEffect(() => {
    if (mode !== 'firebase' && mode !== 'demo') return;

    const checkAlarms = async () => {
      const now = new Date();
      const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      for (const task of personalTasks) {
        if (task.status !== 'active' || !task.alarmTime || task.alarmTriggered) continue;
        const alarmHHMM = task.alarmTime.includes('T')
          ? task.alarmTime.split('T')[1]?.slice(0, 5)
          : task.alarmTime.slice(0, 5);
        if (!alarmHHMM) continue;

        if (currentHHMM >= alarmHHMM) {
          playAlarmChime();
          toast.info(`Alarm: ${task.title}`, {
            description: `Scheduled reminder for ${alarmHHMM}`,
            duration: 10000,
          });
          if (mode === 'firebase') {
            try {
              await updateDoc(doc(db, 'personalTasks', task.id), {
                alarmTriggered: true,
                updatedAt: serverTimestamp(),
              });
            } catch {
              // Ignore alarm flag error
            }
          } else {
            setPersonalTasks((prev) =>
              prev.map((t) => (t.id === task.id ? { ...t, alarmTriggered: true } : t)),
            );
          }
        }
      }
    };

    void checkAlarms();
    const interval = setInterval(() => {
      void checkAlarms();
    }, 10000);
    return () => clearInterval(interval);
  }, [mode, personalTasks]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `Domain "${window.location.hostname}" is not yet authorized in Firebase Authentication > Settings > Authorized domains.`,
        );
      } else if (code !== 'auth/popup-closed-by-user') {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    }
  }, []);

  const enterDemoMode = useCallback(() => {
    const seed = createDemoWorkspaceSeed();
    setCurrentUser(seed.user);
    setPersonalTasks(seed.personalTasks);
    setNetworkPeople(seed.networkPeople);
    setNetworkRequests(seed.networkRequests);
    setDirectMessages(seed.directMessages);
    setPublicProfilesById(seed.publicProfilesById);
    setDemoEmailByUid(seed.demoEmailByUid);
    setProjects(seed.projects);
    setProjectInvites(seed.projectInvites);

    const memMap: Record<string, ProjectMember[]> = {};
    for (const m of seed.projectMembers) {
      memMap[m.projectId] = [...(memMap[m.projectId] ?? []), m];
    }
    setProjectMembersByProject(memMap);

    const taskMap: Record<string, ProjectTask[]> = {};
    for (const t of seed.projectTasks) {
      taskMap[t.projectId] = [...(taskMap[t.projectId] ?? []), t];
    }
    setProjectTasksByProject(taskMap);

    const msgMap: Record<string, ProjectMessage[]> = {};
    for (const msg of seed.projectMessages) {
      msgMap[msg.projectId] = [...(msgMap[msg.projectId] ?? []), msg];
    }
    setProjectMessagesByProject(msgMap);
    setAuthError(null);
    setMode('demo');
  }, []);

  const signOut = useCallback(async () => {
    const wasFirebase = mode === 'firebase';
    setMode('unauthenticated');
    setCurrentUser(null);
    setPersonalTasks([]);
    setNetworkPeople([]);
    setNetworkRequests([]);
    setDirectMessages([]);
    setProjects([]);
    setProjectInvites([]);
    setProjectMembersByProject({});
    setProjectTasksByProject({});
    setProjectMessagesByProject({});
    if (wasFirebase) {
      await firebaseSignOut(auth);
    }
  }, [mode]);

  // Feature 1 & 2: Save organized or quick-captured tasks (with 0 -> 1 -> 2 hierarchy) ONLY after user confirms
  const savePersonalTaskDrafts = useCallback(
    async (drafts: AiOrganizedTaskDraft[], source: PersonalTaskSource) => {
      if (!currentUser || drafts.length === 0) return;
      const validDrafts = drafts.filter((d) => d.title.trim().length > 0);
      if (validDrafts.length === 0) return;

      const nowIso = new Date().toISOString();
      const todayStr = nowIso.slice(0, 10);

      // Pre-assign Firestore IDs and resolve depth top-down (0 -> 1 -> 2)
      const draftById = new Map(validDrafts.map((d) => [d.id, d]));
      const idByDraftId = new Map<string, string>();
      validDrafts.forEach((d) => idByDraftId.set(d.id, makeId('pt')));
      const resolvedDepthByDraftId = new Map<string, TaskDepth>();

      const resolveDepth = (draftId: string, seen = new Set<string>()): { parentTaskId: string | null; depth: TaskDepth } => {
        if (resolvedDepthByDraftId.has(draftId)) {
          const cachedDepth = resolvedDepthByDraftId.get(draftId)!;
          const d = draftById.get(draftId);
          const pid = d?.parentDraftId && cachedDepth > 0 ? idByDraftId.get(d.parentDraftId) ?? null : null;
          return { parentTaskId: pid, depth: cachedDepth };
        }
        const d = draftById.get(draftId);
        if (!d || !d.parentDraftId || d.parentDraftId === draftId || !draftById.has(d.parentDraftId) || seen.has(draftId)) {
          resolvedDepthByDraftId.set(draftId, 0);
          return { parentTaskId: null, depth: 0 };
        }
        seen.add(draftId);
        const parentRes = resolveDepth(d.parentDraftId, seen);
        if (parentRes.depth >= MAX_TASK_DEPTH) {
          resolvedDepthByDraftId.set(draftId, 0);
          return { parentTaskId: null, depth: 0 };
        }
        const nextDepth = (parentRes.depth + 1) as TaskDepth;
        resolvedDepthByDraftId.set(draftId, nextDepth);
        return { parentTaskId: idByDraftId.get(d.parentDraftId) ?? null, depth: nextDepth };
      };

      const prepared = validDrafts.map((d) => {
        const { parentTaskId, depth } = resolveDepth(d.id);
        return {
          draft: d,
          id: idByDraftId.get(d.id)!,
          parentTaskId,
          depth,
        };
      });
      prepared.sort((a, b) => a.depth - b.depth);

      const created: PersonalTask[] = prepared.map(({ draft: d, id, parentTaskId, depth }) => ({
        id,
        userId: currentUser.id,
        title: d.title.trim().slice(0, 240),
        notes: (d.notes ?? '').trim().slice(0, 1000),
        scheduledTime: d.scheduledTime || null,
        scheduledDate: todayStr,
        priority: d.priority ?? 'medium',
        starred: Boolean(d.starred),
        alarmTime: d.alarmTime || null,
        alarmTriggered: false,
        status: 'active',
        source,
        parentTaskId,
        depth,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));

      if (mode === 'demo') {
        setPersonalTasks((prev) => [...prev, ...created]);
        return;
      }

      try {
        const batch = writeBatch(db);
        for (const t of created) {
          batch.set(doc(db, 'personalTasks', t.id), {
            userId: currentUser.id,
            title: t.title,
            notes: t.notes,
            scheduledTime: t.scheduledTime,
            scheduledDate: t.scheduledDate,
            priority: t.priority,
            starred: t.starred,
            alarmTime: t.alarmTime,
            alarmTriggered: false,
            status: 'active',
            source,
            parentTaskId: t.parentTaskId ?? null,
            depth: t.depth ?? 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'personalTasks');
      }
    },
    [currentUser, mode],
  );

  const addManualPersonalTask = useCallback(
    async (input: {
      title: string;
      scheduledTime?: string | null;
      priority?: TaskPriority;
      starred?: boolean;
      alarmTime?: string | null;
      notes?: string;
      parentTaskId?: string | null;
      depth?: TaskDepth;
    }) => {
      if (!currentUser) return;
      const cleanTitle = input.title.trim().slice(0, 240);
      if (!cleanTitle) return;

      const taskById = new Map(personalTasks.map((t) => [t.id, t]));
      let resolvedParentId: string | null = null;
      let resolvedDepth: TaskDepth = 0;

      if (input.parentTaskId) {
        const parent = taskById.get(input.parentTaskId);
        if (!parent) {
          toast.error('Parent task could not be found.');
          return;
        }
        const parentDepth = getPersonalTaskDepth(parent, taskById);
        if (parentDepth >= MAX_TASK_DEPTH) {
          toast.error('Sub-subtasks (Level 2) cannot have deeper subtasks.');
          return;
        }
        resolvedParentId = parent.id;
        resolvedDepth = (parentDepth + 1) as TaskDepth;
      }

      const nowIso = new Date().toISOString();
      const todayStr = nowIso.slice(0, 10);
      const id = makeId('pt');
      const created: PersonalTask = {
        id,
        userId: currentUser.id,
        title: cleanTitle,
        notes: (input.notes ?? '').trim().slice(0, 1000),
        scheduledTime: input.scheduledTime || null,
        scheduledDate: todayStr,
        priority: input.priority ?? 'medium',
        starred: Boolean(input.starred),
        alarmTime: input.alarmTime || null,
        alarmTriggered: false,
        status: 'active',
        source: 'manual',
        parentTaskId: resolvedParentId,
        depth: resolvedDepth,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const ancestorPatches = computePersonalParentAutoUpdates([...personalTasks, created]);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p.nextStatus]));

      if (mode === 'demo') {
        setPersonalTasks((prev) => [
          ...prev.map((t) =>
            patchMap.has(t.id) ? { ...t, status: patchMap.get(t.id)!, updatedAt: nowIso } : t,
          ),
          created,
        ]);
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'personalTasks', id), {
          userId: currentUser.id,
          title: created.title,
          notes: created.notes,
          scheduledTime: created.scheduledTime,
          scheduledDate: todayStr,
          priority: created.priority,
          starred: created.starred,
          alarmTime: created.alarmTime,
          alarmTriggered: false,
          status: 'active',
          source: 'manual',
          parentTaskId: resolvedParentId,
          depth: resolvedDepth,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        ancestorPatches.forEach((p) => {
          batch.update(doc(db, 'personalTasks', p.taskId), {
            status: p.nextStatus,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `personalTasks/${id}`);
      }
    },
    [currentUser, mode, personalTasks],
  );

  const addManualPersonalTaskTree = useCallback(
    async (drafts: InitialPersonalTaskDraft[], existingParentTaskId?: string | null) => {
      if (!currentUser || drafts.length === 0) return;

      const existingById = new Map(personalTasks.map((t) => [t.id, t]));
      let baseParentId: string | null = null;
      let baseParentDepth = -1;

      if (existingParentTaskId) {
        const parent = existingById.get(existingParentTaskId);
        if (!parent) {
          toast.error('Parent task could not be found.');
          return;
        }
        const pDepth = getPersonalTaskDepth(parent, existingById);
        if (pDepth >= MAX_TASK_DEPTH) {
          toast.error('Sub-subtasks (Level 2) cannot have deeper subtasks.');
          return;
        }
        baseParentId = parent.id;
        baseParentDepth = pDepth;
      }

      const validDrafts = drafts.filter((d) => d.title.trim().length > 0);
      if (validDrafts.length === 0) return;

      const draftById = new Map(validDrafts.map((d) => [d.tempId, d]));
      const idByTempId = new Map<string, string>();
      validDrafts.forEach((d) => idByTempId.set(d.tempId, makeId('pt')));
      const resolvedDepthByTemp = new Map<string, TaskDepth>();
      const resolvedParentByTemp = new Map<string, string | null>();
      const skipped = new Set<string>();

      const resolveNode = (tempId: string, seen = new Set<string>()): boolean => {
        if (resolvedDepthByTemp.has(tempId)) return true;
        if (skipped.has(tempId) || seen.has(tempId)) return false;
        seen.add(tempId);

        const d = draftById.get(tempId);
        if (!d) return false;

        if (!d.parentTempId) {
          const depth = (baseParentId ? baseParentDepth + 1 : 0) as number;
          if (depth > MAX_TASK_DEPTH) {
            skipped.add(tempId);
            return false;
          }
          resolvedDepthByTemp.set(tempId, depth as TaskDepth);
          resolvedParentByTemp.set(tempId, baseParentId);
          return true;
        }

        if (!draftById.has(d.parentTempId) || !resolveNode(d.parentTempId, seen)) {
          skipped.add(tempId);
          return false;
        }
        const pDepth = resolvedDepthByTemp.get(d.parentTempId)!;
        if (pDepth >= MAX_TASK_DEPTH) {
          skipped.add(tempId);
          return false;
        }
        resolvedDepthByTemp.set(tempId, (pDepth + 1) as TaskDepth);
        resolvedParentByTemp.set(tempId, idByTempId.get(d.parentTempId) ?? null);
        return true;
      };

      validDrafts.forEach((d) => {
        resolveNode(d.tempId);
      });

      const nowIso = new Date().toISOString();
      const todayStr = nowIso.slice(0, 10);

      const created: PersonalTask[] = validDrafts
        .filter((d) => resolvedDepthByTemp.has(d.tempId))
        .map((d) => ({
          id: idByTempId.get(d.tempId)!,
          userId: currentUser.id,
          title: d.title.trim().slice(0, 240),
          notes: (d.notes ?? '').trim().slice(0, 1000),
          scheduledTime: d.scheduledTime || null,
          scheduledDate: todayStr,
          priority: d.priority ?? 'medium',
          starred: Boolean(d.starred),
          alarmTime: d.alarmTime || null,
          alarmTriggered: false,
          status: 'active' as PersonalTask['status'],
          source: 'manual' as PersonalTaskSource,
          parentTaskId: resolvedParentByTemp.get(d.tempId) ?? null,
          depth: resolvedDepthByTemp.get(d.tempId) ?? 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        }))
        .sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0));

      if (created.length === 0) return;

      const ancestorPatches = computePersonalParentAutoUpdates([...personalTasks, ...created]);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p.nextStatus]));

      if (mode === 'demo') {
        setPersonalTasks((prev) => [
          ...prev.map((t) =>
            patchMap.has(t.id) ? { ...t, status: patchMap.get(t.id)!, updatedAt: nowIso } : t,
          ),
          ...created,
        ]);
        return;
      }

      try {
        const batch = writeBatch(db);
        for (const t of created) {
          batch.set(doc(db, 'personalTasks', t.id), {
            userId: currentUser.id,
            title: t.title,
            notes: t.notes,
            scheduledTime: t.scheduledTime,
            scheduledDate: todayStr,
            priority: t.priority,
            starred: t.starred,
            alarmTime: t.alarmTime,
            alarmTriggered: false,
            status: 'active',
            source: 'manual',
            parentTaskId: t.parentTaskId ?? null,
            depth: t.depth ?? 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        ancestorPatches.forEach((p) => {
          batch.update(doc(db, 'personalTasks', p.taskId), {
            status: p.nextStatus,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'personalTasks');
      }
    },
    [currentUser, mode, personalTasks],
  );

  const togglePersonalTaskDone = useCallback(
    async (taskId: string) => {
      const target = personalTasks.find((t) => t.id === taskId);
      if (!target) return;

      const hasChildren =
        Boolean(personalTaskMetaById[taskId]?.hasChildren) ||
        personalTasks.some((t) => t.parentTaskId === taskId);
      if (hasChildren) {
        toast.info('Parent tasks complete automatically when all subtasks finish.');
        return;
      }

      const nextStatus: PersonalTask['status'] = target.status === 'done' ? 'active' : 'done';
      const nowIso = new Date().toISOString();
      const simulated = personalTasks.map((t) =>
        t.id === taskId ? { ...t, status: nextStatus, updatedAt: nowIso } : t,
      );
      const ancestorPatches = computePersonalParentAutoUpdates(simulated);
      const patchMap = new Map<string, PersonalTask['status']>(
        ancestorPatches.map((p) => [p.taskId, p.nextStatus]),
      );
      patchMap.set(taskId, nextStatus);

      if (mode === 'demo') {
        setPersonalTasks((prev) =>
          prev.map((t) =>
            patchMap.has(t.id) ? { ...t, status: patchMap.get(t.id)!, updatedAt: nowIso } : t,
          ),
        );
        return;
      }

      try {
        const batch = writeBatch(db);
        patchMap.forEach((statusValue, id) => {
          batch.update(doc(db, 'personalTasks', id), {
            status: statusValue,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `personalTasks/${taskId}`);
      }
    },
    [mode, personalTaskMetaById, personalTasks],
  );

  const togglePersonalTaskStar = useCallback(
    async (taskId: string) => {
      const target = personalTasks.find((t) => t.id === taskId);
      if (!target) return;
      const nextStarred = !target.starred;

      if (mode === 'demo') {
        setPersonalTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, starred: nextStarred, updatedAt: new Date().toISOString() } : t,
          ),
        );
        return;
      }

      try {
        await updateDoc(doc(db, 'personalTasks', taskId), {
          starred: nextStarred,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `personalTasks/${taskId}`);
      }
    },
    [mode, personalTasks],
  );

  const updatePersonalTaskAlarm = useCallback(
    async (taskId: string, alarmTime: string | null) => {
      const cleanAlarm = alarmTime?.trim() ? alarmTime.trim().slice(0, 30) : null;
      if (mode === 'demo') {
        setPersonalTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? { ...t, alarmTime: cleanAlarm, alarmTriggered: false, updatedAt: new Date().toISOString() }
              : t,
          ),
        );
        return;
      }

      try {
        await updateDoc(doc(db, 'personalTasks', taskId), {
          alarmTime: cleanAlarm,
          alarmTriggered: false,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `personalTasks/${taskId}`);
      }
    },
    [mode],
  );

  const deletePersonalTask = useCallback(
    async (taskId: string) => {
      const descendantIds = collectPersonalDescendantIds(taskId, personalTasks);
      const idsToDelete = new Set([taskId, ...descendantIds]);
      const remaining = personalTasks.filter((t) => !idsToDelete.has(t.id));
      const ancestorPatches = computePersonalParentAutoUpdates(remaining);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p.nextStatus]));
      const nowIso = new Date().toISOString();

      if (mode === 'demo') {
        setPersonalTasks((prev) =>
          prev
            .filter((t) => !idsToDelete.has(t.id))
            .map((t) =>
              patchMap.has(t.id) ? { ...t, status: patchMap.get(t.id)!, updatedAt: nowIso } : t,
            ),
        );
        return;
      }
      try {
        const batch = writeBatch(db);
        idsToDelete.forEach((id) => {
          batch.delete(doc(db, 'personalTasks', id));
        });
        ancestorPatches.forEach((p) => {
          batch.update(doc(db, 'personalTasks', p.taskId), {
            status: p.nextStatus,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `personalTasks/${taskId}`);
      }
    },
    [mode, personalTasks],
  );

  // Feature 4: Network Add (Existing Registered Users Only) / Remove
  const findRegisteredUserByEmail = useCallback(
    async (rawEmail: string) => {
      const cleanEmail = rawEmail.trim().toLowerCase().slice(0, 254);
      if (!cleanEmail) return null;

      if (mode === 'demo') {
        const matchedUid = Object.entries(demoEmailByUid).find(
          ([, email]) => email.toLowerCase() === cleanEmail,
        )?.[0];
        if (!matchedUid) return null;
        const prof = publicProfilesById[matchedUid];
        if (!prof) return null;
        return {
          userId: prof.id,
          name: prof.name,
          email: cleanEmail,
          roleLabel: prof.roleLabel,
          skills: prof.skills,
          activeTaskCount: prof.activeTaskCount,
        };
      }

      const emailHash = await hashEmail(cleanEmail);
      let dirSnap;
      try {
        dirSnap = await getDoc(doc(db, 'emailDirectory', emailHash));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `emailDirectory/${emailHash}`);
      }
      if (!dirSnap.exists()) {
        return null;
      }

      const dirData = dirSnap.data();
      const targetUserId = String(dirData.userId ?? '').trim();
      if (!targetUserId) return null;

      let skills: string[] = [];
      let activeTaskCount = 0;
      let roleLabel = String(dirData.roleLabel ?? 'Member');
      let name = String(dirData.name ?? cleanEmail.split('@')[0] ?? 'User');

      const cachedProfile = publicProfilesById[targetUserId];
      if (cachedProfile) {
        name = cachedProfile.name || name;
        roleLabel = cachedProfile.roleLabel || roleLabel;
        skills = cachedProfile.skills;
        activeTaskCount = cachedProfile.activeTaskCount;
      } else {
        try {
          const pubSnap = await getDoc(doc(db, 'publicProfiles', targetUserId));
          if (pubSnap.exists()) {
            const pubData = pubSnap.data();
            name = String(pubData.name ?? name);
            roleLabel = String(pubData.roleLabel ?? roleLabel);
            skills = Array.isArray(pubData.skills) ? pubData.skills.map(String) : [];
            activeTaskCount = typeof pubData.activeTaskCount === 'number' ? pubData.activeTaskCount : 0;
          }
        } catch {
          // Profile may have isDiscoverable=false; emailDirectory metadata is sufficient
        }
      }

      return {
        userId: targetUserId,
        name,
        email: cleanEmail,
        roleLabel,
        skills,
        activeTaskCount,
      };
    },
    [demoEmailByUid, mode, publicProfilesById],
  );

  const sendNetworkRequest = useCallback(
    async (user: {
      userId: string;
      name: string;
      email?: string | null;
      roleLabel?: string;
      skills?: string[];
    }) => {
      if (!currentUser) return;
      const check = validateNetworkAddTarget({
        targetUserId: user.userId,
        targetName: user.name,
        currentUserId: currentUser.id,
        existingNetworkPeople: networkPeople,
        networkRequests,
      });
      if (!check.ok) {
        throw new Error(check.reason);
      }

      const selfProfile = publicProfilesById[currentUser.id];
      const senderName = (currentUser.name || 'TrackFlow User').trim().slice(0, 100);
      const senderRoleLabel = (selfProfile?.roleLabel || 'Member').trim().slice(0, 80);
      const senderSkills = (selfProfile?.skills ?? []).slice(0, 10);

      const receiverName = user.name.trim().slice(0, 100) || 'TrackFlow User';
      const receiverRoleLabel = (user.roleLabel?.trim() || 'Member').slice(0, 80);
      const receiverSkills = (user.skills ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 10);

      const reqId = makeId('nreq');
      const nowIso = new Date().toISOString();
      const participantIds = [currentUser.id, user.userId];

      if (mode === 'demo') {
        setNetworkRequests((prev) => [
          {
            id: reqId,
            senderId: currentUser.id,
            senderName,
            senderRoleLabel,
            senderSkills,
            receiverId: user.userId,
            receiverName,
            receiverRoleLabel,
            receiverSkills,
            participantIds,
            status: 'pending',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          ...prev,
        ]);
        return;
      }

      try {
        await setDoc(doc(db, 'networkRequests', reqId), {
          senderId: currentUser.id,
          senderName,
          senderRoleLabel,
          senderSkills,
          receiverId: user.userId,
          receiverName,
          receiverRoleLabel,
          receiverSkills,
          participantIds,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `networkRequests/${reqId}`);
      }
    },
    [currentUser, mode, networkPeople, networkRequests, publicProfilesById],
  );

  const acceptNetworkRequest = useCallback(
    async (requestId: string) => {
      if (!currentUser) return;
      const req = networkRequests.find(
        (r) => r.id === requestId && r.receiverId === currentUser.id && r.status === 'pending',
      );
      if (!req) return;

      const nowIso = new Date().toISOString();
      const senderProfile = publicProfilesById[req.senderId];
      const alreadyHasSender = networkPeople.some((p) => p.linkedUserId === req.senderId);

      if (mode === 'demo') {
        setNetworkRequests((prev) =>
          prev.map((r) => (r.id === req.id ? { ...r, status: 'accepted', updatedAt: nowIso } : r)),
        );
        if (!alreadyHasSender) {
          setNetworkPeople((prev) => [
            ...prev,
            {
              id: makeId('net'),
              ownerId: currentUser.id,
              name: req.senderName,
              email: demoEmailByUid[req.senderId] ?? null,
              roleLabel: req.senderRoleLabel || 'Member',
              skills: req.senderSkills,
              basePersonalTasks: senderProfile?.activeTaskCount ?? 0,
              linkedUserId: req.senderId,
              connectionRequestId: req.id,
              isDemo: false,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ]);
        }
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'networkRequests', req.id), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });

        if (!alreadyHasSender) {
          batch.set(doc(db, 'networkPeople', makeId('net')), {
            ownerId: currentUser.id,
            name: req.senderName.slice(0, 100),
            email: null,
            roleLabel: (req.senderRoleLabel || 'Member').slice(0, 80),
            skills: req.senderSkills.slice(0, 10),
            basePersonalTasks: 0,
            linkedUserId: req.senderId,
            connectionRequestId: req.id,
            isDemo: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // Atomic mutual add on sender's network (verified by isMutualAcceptForNetworkPerson in firestore.rules)
        batch.set(doc(db, 'networkPeople', makeId('net')), {
          ownerId: req.senderId,
          name: (currentUser.name || req.receiverName || 'TrackFlow User').slice(0, 100),
          email: null,
          roleLabel: (publicProfilesById[currentUser.id]?.roleLabel || req.receiverRoleLabel || 'Member').slice(0, 80),
          skills: (publicProfilesById[currentUser.id]?.skills ?? req.receiverSkills).slice(0, 10),
          basePersonalTasks: 0,
          linkedUserId: currentUser.id,
          connectionRequestId: req.id,
          isDemo: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `networkRequests/${req.id}`);
      }
    },
    [currentUser, demoEmailByUid, mode, networkPeople, networkRequests, publicProfilesById],
  );

  const declineNetworkRequest = useCallback(
    async (requestId: string) => {
      if (!currentUser) return;
      const req = networkRequests.find(
        (r) => r.id === requestId && r.receiverId === currentUser.id && r.status === 'pending',
      );
      if (!req) return;

      if (mode === 'demo') {
        setNetworkRequests((prev) =>
          prev.map((r) =>
            r.id === req.id ? { ...r, status: 'declined', updatedAt: new Date().toISOString() } : r,
          ),
        );
        return;
      }

      try {
        await updateDoc(doc(db, 'networkRequests', req.id), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `networkRequests/${req.id}`);
      }
    },
    [currentUser, mode, networkRequests],
  );

  const cancelNetworkRequest = useCallback(
    async (requestId: string) => {
      if (!currentUser) return;
      if (mode === 'demo') {
        setNetworkRequests((prev) => prev.filter((r) => r.id !== requestId));
        return;
      }
      try {
        await deleteDoc(doc(db, 'networkRequests', requestId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `networkRequests/${requestId}`);
      }
    },
    [currentUser, mode],
  );

  const removeNetworkPerson = useCallback(
    async (personId: string) => {
      if (mode === 'demo') {
        setNetworkPeople((prev) => prev.filter((p) => p.id !== personId));
        return;
      }
      try {
        await deleteDoc(doc(db, 'networkPeople', personId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `networkPeople/${personId}`);
      }
    },
    [mode],
  );

  const sendDirectMessage = useCallback(
    async (recipientUserId: string, text: string) => {
      if (!currentUser) return;
      const cleanRecipient = recipientUserId.trim();
      const cleanText = text.trim().slice(0, 2000);
      if (!cleanRecipient || cleanRecipient === currentUser.id || !cleanText) return;

      const conversationId = buildConversationId(currentUser.id, cleanRecipient);
      const participantIds = [currentUser.id, cleanRecipient].sort();
      const msgId = makeId('dm');
      const nowIso = new Date().toISOString();

      if (mode === 'demo') {
        setDirectMessages((prev) => [
          ...prev,
          {
            id: msgId,
            conversationId,
            participantIds,
            senderId: currentUser.id,
            senderName: currentUser.name,
            recipientId: cleanRecipient,
            text: cleanText,
            createdAt: nowIso,
          },
        ]);
        return;
      }

      try {
        await setDoc(doc(db, 'directMessages', msgId), {
          conversationId,
          participantIds,
          senderId: currentUser.id,
          senderName: currentUser.name.slice(0, 100),
          recipientId: cleanRecipient,
          text: cleanText,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `directMessages/${msgId}`);
      }
    },
    [currentUser, mode],
  );

  // Feature 3: Collaborative Projects (Invitation + Acceptance + Admin-only creation/AI)
  const createProject = useCallback(
    async (input: {
      name: string;
      description: string;
      initialNetworkMemberIds?: string[];
      initialTasks?: InitialProjectTaskDraft[];
    }) => {
      if (!currentUser) return '';
      const cleanName = input.name.trim().slice(0, 140);
      if (!cleanName) return '';
      const cleanDesc = input.description.trim().slice(0, 1000);
      const projId = makeId('proj');
      const nowIso = new Date().toISOString();

      const selectedPeople = networkPeople.filter(
        (p) => (input.initialNetworkMemberIds ?? []).includes(p.id) && Boolean(p.linkedUserId) && p.linkedUserId !== currentUser.id,
      );
      const memberIds = [currentUser.id];

      const adminMember: ProjectMember = {
        id: `pm_admin_${currentUser.id.slice(0, 12)}`,
        projectId: projId,
        adminId: currentUser.id,
        memberIds,
        networkPersonId: null,
        linkedUserId: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        roleTitle: 'Admin & Owner',
        skills: ['Management', 'Admin'],
        isProjectAdmin: true,
        createdAt: nowIso,
      };

      const pendingInvites: ProjectInvite[] = selectedPeople.map((p) => {
        const inviteeId = String(p.linkedUserId);
        return {
          id: buildProjectInviteId(projId, inviteeId),
          projectId: projId,
          projectName: cleanName,
          projectDescription: cleanDesc,
          adminId: currentUser.id,
          adminName: currentUser.name.slice(0, 100),
          inviteeId,
          inviteeName: p.name.slice(0, 100),
          inviteeRoleTitle: p.roleLabel.slice(0, 80),
          inviteeSkills: p.skills.slice(0, 10),
          networkPersonId: p.id,
          participantIds: [currentUser.id, inviteeId],
          status: 'pending',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      });

      // Normalize initial 0 -> 1 -> 2 task hierarchy drafts strictly capped at depth 2
      const rawDrafts = (input.initialTasks ?? []).filter((t) => t.title.trim().length > 0);
      const orderedDrafts = [
        ...rawDrafts.filter((t) => !t.parentTempId || t.depth === 0),
        ...rawDrafts.filter((t) => t.parentTempId && t.depth === 1),
        ...rawDrafts.filter((t) => t.parentTempId && t.depth === 2),
      ];
      const tempToRealId = new Map<string, string>();
      const realDepthById = new Map<string, TaskDepth>();
      const createdInitialTasks: ProjectTask[] = [];

      for (const draft of orderedDrafts) {
        let parentTaskId: string | null = null;
        let depth: TaskDepth = 0;

        if (draft.parentTempId) {
          const resolvedParentId = tempToRealId.get(draft.parentTempId);
          if (!resolvedParentId) continue;
          const parentDepth = realDepthById.get(resolvedParentId) ?? 0;
          if (parentDepth >= MAX_TASK_DEPTH) continue;
          parentTaskId = resolvedParentId;
          depth = (parentDepth + 1) as TaskDepth;
        }

        const realId = makeId('prjt');
        tempToRealId.set(draft.tempId, realId);
        realDepthById.set(realId, depth);
        const cleanDueDate =
          draft.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(draft.dueDate.trim())
            ? draft.dueDate.trim().slice(0, 20)
            : null;

        createdInitialTasks.push({
          id: realId,
          projectId: projId,
          adminId: currentUser.id,
          memberIds,
          title: draft.title.trim().slice(0, 240),
          description: draft.description.trim().slice(0, 1000),
          roleTag: draft.roleTag?.trim().slice(0, 60) || null,
          priority: draft.priority ?? 'medium',
          dueDate: cleanDueDate,
          dependsOnTaskIds: [],
          parentTaskId,
          depth,
          assigneeMemberId: null,
          assigneeName: null,
          assigneeLinkedUserId: null,
          status: 'todo',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      if (mode === 'demo') {
        const newProj: Project = {
          id: projId,
          name: cleanName,
          description: cleanDesc,
          adminId: currentUser.id,
          adminName: currentUser.name,
          memberIds,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setProjects((prev) => [newProj, ...prev]);
        setProjectMembersByProject((prev) => ({ ...prev, [projId]: [adminMember] }));
        setProjectTasksByProject((prev) => ({ ...prev, [projId]: createdInitialTasks }));
        setProjectMessagesByProject((prev) => ({ ...prev, [projId]: [] }));
        if (pendingInvites.length > 0) {
          setProjectInvites((prev) => [...pendingInvites, ...prev]);
        }
        return projId;
      }

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'projects', projId), {
          name: cleanName,
          description: cleanDesc,
          adminId: currentUser.id,
          adminName: currentUser.name.slice(0, 100),
          memberIds,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'projects', projId, 'members', adminMember.id), {
          projectId: projId,
          adminId: currentUser.id,
          memberIds,
          networkPersonId: null,
          linkedUserId: currentUser.id,
          name: adminMember.name.slice(0, 100),
          email: adminMember.email ?? null,
          roleTitle: adminMember.roleTitle.slice(0, 80),
          skills: adminMember.skills.slice(0, 10),
          isProjectAdmin: true,
          createdAt: serverTimestamp(),
        });

        for (const inv of pendingInvites) {
          batch.set(doc(db, 'projectInvites', inv.id), {
            projectId: inv.projectId,
            projectName: inv.projectName,
            projectDescription: inv.projectDescription,
            adminId: inv.adminId,
            adminName: inv.adminName,
            inviteeId: inv.inviteeId,
            inviteeName: inv.inviteeName,
            inviteeRoleTitle: inv.inviteeRoleTitle,
            inviteeSkills: inv.inviteeSkills,
            networkPersonId: inv.networkPersonId ?? null,
            participantIds: inv.participantIds,
            status: 'pending',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        for (const t of createdInitialTasks) {
          batch.set(doc(db, 'projects', projId, 'tasks', t.id), {
            projectId: projId,
            adminId: currentUser.id,
            memberIds,
            title: t.title,
            description: t.description,
            roleTag: t.roleTag ?? null,
            priority: t.priority,
            dueDate: t.dueDate ?? null,
            dependsOnTaskIds: [],
            parentTaskId: t.parentTaskId ?? null,
            depth: t.depth ?? 0,
            assigneeMemberId: null,
            assigneeName: null,
            assigneeLinkedUserId: null,
            status: 'todo',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        return projId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `projects/${projId}`);
      }
    },
    [currentUser, mode, networkPeople],
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can delete this project.');
        return;
      }

      if (mode === 'demo') {
        setProjects((prev) => prev.filter((p) => p.id !== projectId));
        setProjectInvites((prev) => prev.filter((inv) => inv.projectId !== projectId));
        setProjectMembersByProject((prev) => {
          const next = { ...prev };
          delete next[projectId];
          return next;
        });
        setProjectTasksByProject((prev) => {
          const next = { ...prev };
          delete next[projectId];
          return next;
        });
        setProjectMessagesByProject((prev) => {
          const next = { ...prev };
          delete next[projectId];
          return next;
        });
        return;
      }

      try {
        const [memSnap, taskSnap, msgSnap, inviteSnap] = await Promise.all([
          getDocs(query(collection(db, 'projects', projectId, 'members'), where('memberIds', 'array-contains', currentUser.id))),
          getDocs(query(collection(db, 'projects', projectId, 'tasks'), where('memberIds', 'array-contains', currentUser.id))),
          getDocs(query(collection(db, 'projects', projectId, 'messages'), where('memberIds', 'array-contains', currentUser.id))),
          getDocs(query(collection(db, 'projectInvites'), where('participantIds', 'array-contains', currentUser.id))),
        ]);
        const batch = writeBatch(db);
        memSnap.docs.forEach((d) => batch.delete(d.ref));
        taskSnap.docs.forEach((d) => batch.delete(d.ref));
        msgSnap.docs.forEach((d) => batch.delete(d.ref));
        inviteSnap.docs
          .filter((d) => d.data().projectId === projectId)
          .forEach((d) => batch.delete(d.ref));
        batch.delete(doc(db, 'projects', projectId));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}`);
      }
    },
    [currentUser, mode, projects],
  );

  const sendProjectInvite = useCallback(
    async (projectId: string, person: NetworkPerson, roleTitle?: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can invite members.');
        return;
      }

      if (!person.linkedUserId) {
        toast.error(`${person.name} is not linked to a registered TrackFlow account.`);
        return;
      }
      const inviteeId = person.linkedUserId;
      if (inviteeId === currentUser.id) {
        toast.info('You are already the Admin of this project.');
        return;
      }

      const existingMembers = projectMembersByProject[projectId] ?? [];
      if (
        existingMembers.some(
          (m) =>
            m.linkedUserId === inviteeId ||
            m.networkPersonId === person.id ||
            m.name.toLowerCase() === person.name.toLowerCase(),
        )
      ) {
        toast.info(`${person.name} is already a member of this project.`);
        return;
      }

      const inviteId = buildProjectInviteId(projectId, inviteeId);
      const existingInvite = projectInvites.find((inv) => inv.id === inviteId);
      if (existingInvite?.status === 'pending') {
        toast.info(`Invitation already pending for ${person.name}.`);
        return;
      }

      const nowIso = new Date().toISOString();
      const invitePayload: ProjectInvite = {
        id: inviteId,
        projectId,
        projectName: proj.name.slice(0, 140),
        projectDescription: proj.description.slice(0, 1000),
        adminId: proj.adminId,
        adminName: proj.adminName.slice(0, 100),
        inviteeId,
        inviteeName: person.name.slice(0, 100),
        inviteeRoleTitle: (roleTitle?.trim() || person.roleLabel).slice(0, 80),
        inviteeSkills: person.skills.slice(0, 10),
        networkPersonId: person.id,
        participantIds: [proj.adminId, inviteeId],
        status: 'pending',
        createdAt: existingInvite?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      if (mode === 'demo') {
        setProjectInvites((prev) => [invitePayload, ...prev.filter((inv) => inv.id !== inviteId)]);
        toast.success(`Project invitation sent to ${person.name}.`);
        return;
      }

      try {
        if (existingInvite?.status === 'declined') {
          await updateDoc(doc(db, 'projectInvites', inviteId), {
            status: 'pending',
            projectName: invitePayload.projectName,
            projectDescription: invitePayload.projectDescription,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'projectInvites', inviteId), {
            projectId: invitePayload.projectId,
            projectName: invitePayload.projectName,
            projectDescription: invitePayload.projectDescription,
            adminId: invitePayload.adminId,
            adminName: invitePayload.adminName,
            inviteeId: invitePayload.inviteeId,
            inviteeName: invitePayload.inviteeName,
            inviteeRoleTitle: invitePayload.inviteeRoleTitle,
            inviteeSkills: invitePayload.inviteeSkills,
            networkPersonId: invitePayload.networkPersonId,
            participantIds: invitePayload.participantIds,
            status: 'pending',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        toast.success(`Project invitation sent to ${person.name}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `projectInvites/${inviteId}`);
      }
    },
    [currentUser, mode, projectInvites, projectMembersByProject, projects],
  );

  const acceptProjectInvite = useCallback(
    async (inviteId: string) => {
      if (!currentUser) return;
      const invite = projectInvites.find(
        (inv) => inv.id === inviteId && inv.inviteeId === currentUser.id && inv.status === 'pending',
      );
      if (!invite) return;

      const nowIso = new Date().toISOString();

      if (mode === 'demo') {
        setProjectInvites((prev) =>
          prev.map((inv) => (inv.id === inviteId ? { ...inv, status: 'accepted', updatedAt: nowIso } : inv)),
        );

        const alreadyProjectExists = projects.some((p) => p.id === invite.projectId);
        if (!alreadyProjectExists && invite.projectId === 'proj_demo_portal') {
          const bundle = createDemoInvitedProjectBundle(
            {
              id: currentUser.id,
              name: currentUser.name,
              email: currentUser.email,
            },
            nowIso,
          );
          setProjects((prev) => [bundle.project, ...prev]);
          setProjectMembersByProject((prev) => ({ ...prev, [bundle.project.id]: bundle.members }));
          setProjectTasksByProject((prev) => ({ ...prev, [bundle.project.id]: bundle.tasks }));
          setProjectMessagesByProject((prev) => ({ ...prev, [bundle.project.id]: bundle.messages }));
        } else if (alreadyProjectExists) {
          const targetProj = projects.find((p) => p.id === invite.projectId)!;
          const nextMemberIds = Array.from(new Set([...targetProj.memberIds, currentUser.id])).slice(0, 25);
          const selfProfile = publicProfilesById[currentUser.id];
          const newMember: ProjectMember = {
            id: makeId('pm'),
            projectId: invite.projectId,
            adminId: invite.adminId,
            memberIds: nextMemberIds,
            networkPersonId: invite.networkPersonId ?? null,
            linkedUserId: currentUser.id,
            name: currentUser.name,
            email: currentUser.email,
            roleTitle: selfProfile?.roleLabel || invite.inviteeRoleTitle || 'Member',
            skills: selfProfile?.skills ?? invite.inviteeSkills,
            isProjectAdmin: false,
            createdAt: nowIso,
          };
          setProjects((prev) =>
            prev.map((p) =>
              p.id === invite.projectId ? { ...p, memberIds: nextMemberIds, updatedAt: nowIso } : p,
            ),
          );
          setProjectMembersByProject((prev) => ({
            ...prev,
            [invite.projectId]: [...(prev[invite.projectId] ?? []), newMember],
          }));
        }
        toast.success(`Joined ${invite.projectName}! You are now a project member.`);
        return;
      }

      try {
        const projRef = doc(db, 'projects', invite.projectId);
        const projSnap = await getDoc(projRef);
        if (!projSnap.exists()) {
          toast.error('This project no longer exists.');
          return;
        }
        const projData = projSnap.data();
        const currentMemberIds = Array.isArray(projData.memberIds) ? projData.memberIds.map(String) : [invite.adminId];
        const nextMemberIds = Array.from(new Set([...currentMemberIds, currentUser.id])).slice(0, 25);

        const selfProfile = publicProfilesById[currentUser.id];
        const memberId = makeId('pm');
        const batch = writeBatch(db);

        batch.update(doc(db, 'projectInvites', invite.id), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });

        if (!currentMemberIds.includes(currentUser.id)) {
          batch.update(projRef, {
            memberIds: nextMemberIds,
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'projects', invite.projectId, 'members', memberId), {
          projectId: invite.projectId,
          adminId: String(projData.adminId ?? invite.adminId),
          memberIds: nextMemberIds,
          networkPersonId: invite.networkPersonId ?? null,
          linkedUserId: currentUser.id,
          name: (currentUser.name || invite.inviteeName || 'Member').slice(0, 100),
          email: currentUser.email ? currentUser.email.slice(0, 254) : null,
          roleTitle: (selfProfile?.roleLabel || invite.inviteeRoleTitle || 'Member').slice(0, 80),
          skills: (selfProfile?.skills ?? invite.inviteeSkills).slice(0, 10),
          isProjectAdmin: false,
          createdAt: serverTimestamp(),
        });

        await batch.commit();
        toast.success(`Joined ${invite.projectName}! You are now a project member.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `projectInvites/${invite.id}`);
      }
    },
    [currentUser, mode, projectInvites, projects, publicProfilesById],
  );

  const declineProjectInvite = useCallback(
    async (inviteId: string) => {
      if (!currentUser) return;
      const invite = projectInvites.find(
        (inv) => inv.id === inviteId && inv.inviteeId === currentUser.id && inv.status === 'pending',
      );
      if (!invite) return;

      if (mode === 'demo') {
        setProjectInvites((prev) =>
          prev.map((inv) =>
            inv.id === inviteId ? { ...inv, status: 'declined', updatedAt: new Date().toISOString() } : inv,
          ),
        );
        return;
      }

      try {
        await updateDoc(doc(db, 'projectInvites', invite.id), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `projectInvites/${invite.id}`);
      }
    },
    [currentUser, mode, projectInvites],
  );

  const cancelProjectInvite = useCallback(
    async (inviteId: string) => {
      if (!currentUser) return;
      if (mode === 'demo') {
        setProjectInvites((prev) => prev.filter((inv) => inv.id !== inviteId));
        return;
      }
      try {
        await deleteDoc(doc(db, 'projectInvites', inviteId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `projectInvites/${inviteId}`);
      }
    },
    [currentUser, mode],
  );

  const removeProjectMember = useCallback(
    async (projectId: string, memberId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can remove members.');
        return;
      }

      const members = projectMembersByProject[projectId] ?? [];
      const target = members.find((m) => m.id === memberId);
      if (!target) return;
      if (target.isProjectAdmin || target.linkedUserId === proj.adminId) {
        toast.error('The project Admin cannot be removed.');
        return;
      }

      const nextMemberIds = target.linkedUserId
        ? proj.memberIds.filter((id) => id !== target.linkedUserId || id === proj.adminId)
        : proj.memberIds;

      if (mode === 'demo') {
        setProjects((prev) =>
          prev.map((p) => (p.id === projectId ? { ...p, memberIds: nextMemberIds } : p)),
        );
        setProjectMembersByProject((prev) => ({
          ...prev,
          [projectId]: (prev[projectId] ?? []).filter((m) => m.id !== memberId),
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'projects', projectId, 'members', memberId));
        if (target.linkedUserId && nextMemberIds.length !== proj.memberIds.length) {
          batch.update(doc(db, 'projects', projectId), {
            memberIds: nextMemberIds,
            updatedAt: serverTimestamp(),
          });
          members
            .filter((m) => m.id !== memberId)
            .forEach((m) => batch.update(doc(db, 'projects', projectId, 'members', m.id), { memberIds: nextMemberIds }));
          (projectTasksByProject[projectId] ?? []).forEach((t) =>
            batch.update(doc(db, 'projects', projectId, 'tasks', t.id), {
              memberIds: nextMemberIds,
              updatedAt: serverTimestamp(),
            }),
          );
        }
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}/members/${memberId}`);
      }
    },
    [currentUser, mode, projectMembersByProject, projectTasksByProject, projects],
  );

  const updateProfile = useCallback(
    async (input: {
      name: string;
      age?: number | null;
      gender?: string | null;
      roleLabel?: string;
      skills?: string[];
    }) => {
      if (!currentUser) return;
      const cleanName = input.name.trim().slice(0, 100);
      if (!cleanName) {
        toast.error('Name cannot be empty.');
        return;
      }
      const cleanAge =
        typeof input.age === 'number' && Number.isFinite(input.age) && input.age >= 10 && input.age <= 120
          ? Math.round(input.age)
          : null;
      const cleanGender = input.gender?.trim() ? input.gender.trim().slice(0, 40) : null;
      const cleanRole = (input.roleLabel ?? 'Member').trim().slice(0, 80) || 'Member';
      const cleanSkills = Array.from(
        new Set((input.skills ?? []).map((s) => s.trim().slice(0, 40)).filter(Boolean)),
      ).slice(0, 10);
      const nowIso = new Date().toISOString();

      if (mode === 'demo') {
        setCurrentUser((prev) =>
          prev
            ? {
                ...prev,
                name: cleanName,
                age: cleanAge,
                gender: cleanGender,
                roleLabel: cleanRole,
                skills: cleanSkills,
                updatedAt: nowIso,
              }
            : prev,
        );
        setPublicProfilesById((prev) => ({
          ...prev,
          [currentUser.id]: {
            ...(prev[currentUser.id] ?? {
              id: currentUser.id,
              activeTaskCount: selfWorkload.totalActiveTasks,
              workloadPct: selfWorkload.workloadPct,
              workloadStatus: selfWorkload.workloadStatus,
              isDiscoverable: true,
            }),
            name: cleanName,
            roleLabel: cleanRole,
            skills: cleanSkills,
            updatedAt: nowIso,
          },
        }));
        setProjectMembersByProject((prev) => {
          const next: Record<string, ProjectMember[]> = {};
          for (const [pid, list] of Object.entries(prev)) {
            next[pid] = list.map((m) =>
              m.linkedUserId === currentUser.id
                ? { ...m, name: cleanName, roleTitle: m.isProjectAdmin ? m.roleTitle : cleanRole, skills: cleanSkills }
                : m,
            );
          }
          return next;
        });
        toast.success('Profile saved.');
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', currentUser.id), {
          name: cleanName,
          age: cleanAge,
          gender: cleanGender,
          roleLabel: cleanRole,
          skills: cleanSkills,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'publicProfiles', currentUser.id), {
          name: cleanName,
          roleLabel: cleanRole,
          skills: cleanSkills,
          updatedAt: serverTimestamp(),
        });
        if (currentUser.email) {
          const emailHash = await hashEmail(currentUser.email);
          batch.update(doc(db, 'emailDirectory', emailHash), {
            userId: currentUser.id,
            name: cleanName,
            roleLabel: cleanRole,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        setCurrentUser((prev) =>
          prev
            ? {
                ...prev,
                name: cleanName,
                age: cleanAge,
                gender: cleanGender,
                roleLabel: cleanRole,
                skills: cleanSkills,
                updatedAt: nowIso,
              }
            : prev,
        );
        toast.success('Profile saved and synced for GTD task assignment.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.id}`);
      }
    },
    [currentUser, mode, selfWorkload],
  );

  const addProjectTaskManual = useCallback(
    async (
      projectId: string,
      input: {
        title: string;
        description?: string;
        roleTag?: string;
        priority?: TaskPriority;
        dueDate?: string | null;
        dependsOnTaskIds?: string[];
        parentTaskId?: string | null;
        assigneeMemberId?: string | null;
      },
    ) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can add tasks.');
        return;
      }
      const cleanTitle = input.title.trim().slice(0, 240);
      if (!cleanTitle) return;

      const existingTasks = projectTasksByProject[projectId] ?? [];
      const taskById = new Map(existingTasks.map((t) => [t.id, t]));
      let resolvedParentId: string | null = null;
      let resolvedDepth: TaskDepth = 0;

      if (input.parentTaskId) {
        const parent = taskById.get(input.parentTaskId);
        if (!parent) {
          toast.error('Parent task could not be found.');
          return;
        }
        const parentDepth = getTaskDepth(parent, taskById);
        if (parentDepth >= MAX_TASK_DEPTH) {
          toast.error('Sub-subtasks (Level 2) cannot have deeper subtasks.');
          return;
        }
        resolvedParentId = parent.id;
        resolvedDepth = (parentDepth + 1) as TaskDepth;
      }

      const members = projectMembersByProject[projectId] ?? [];
      const assignee = input.assigneeMemberId ? members.find((m) => m.id === input.assigneeMemberId) : null;
      const cleanDueDate =
        input.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate.trim())
          ? input.dueDate.trim().slice(0, 20)
          : null;
      const cleanDeps = sanitizeProjectTaskDependencies({
        parentTaskId: resolvedParentId,
        candidateDepIds: input.dependsOnTaskIds ?? [],
        tasks: existingTasks,
      });
      const taskId = makeId('prjt');
      const nowIso = new Date().toISOString();
      const created: ProjectTask = {
        id: taskId,
        projectId,
        adminId: proj.adminId,
        memberIds: proj.memberIds,
        title: cleanTitle,
        description: (input.description ?? '').trim().slice(0, 1000),
        roleTag: input.roleTag?.trim().slice(0, 60) || null,
        priority: input.priority ?? 'medium',
        dueDate: cleanDueDate,
        dependsOnTaskIds: cleanDeps,
        parentTaskId: resolvedParentId,
        depth: resolvedDepth,
        assigneeMemberId: assignee?.id ?? null,
        assigneeName: assignee?.name ?? null,
        assigneeLinkedUserId: assignee?.linkedUserId ?? null,
        status: 'todo',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const ancestorPatches = computeParentAutoRollups([...existingTasks, created]);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p]));
      const existingById = new Map(existingTasks.map((t) => [t.id, t]));

      if (mode === 'demo') {
        setProjectTasksByProject((prev) => ({
          ...prev,
          [projectId]: [
            ...(prev[projectId] ?? []).map((t) =>
              applyParentRollupDemo(t, patchMap.get(t.id), currentUser.id, nowIso),
            ),
            created,
          ],
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'projects', projectId, 'tasks', taskId), {
          projectId,
          adminId: proj.adminId,
          memberIds: proj.memberIds,
          title: cleanTitle,
          description: (input.description ?? '').trim().slice(0, 1000),
          roleTag: input.roleTag?.trim().slice(0, 60) || null,
          priority: input.priority ?? 'medium',
          dueDate: cleanDueDate,
          dependsOnTaskIds: cleanDeps,
          parentTaskId: resolvedParentId,
          depth: resolvedDepth,
          assigneeMemberId: assignee?.id ?? null,
          assigneeName: assignee?.name ?? null,
          assigneeLinkedUserId: assignee?.linkedUserId ?? null,
          status: 'todo',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        ancestorPatches.forEach((p) => {
          batch.update(
            doc(db, 'projects', projectId, 'tasks', p.taskId),
            buildParentRollupFirestoreUpdate(existingById.get(p.taskId), p, currentUser.id, nowIso),
          );
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `projects/${projectId}/tasks/${taskId}`);
      }
    },
    [currentUser, mode, projectMembersByProject, projectTasksByProject, projects],
  );

  const confirmProjectTaskDrafts = useCallback(
    async (projectId: string, drafts: AiProjectTaskDraft[]) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can confirm AI project tasks.');
        return;
      }
      if (drafts.length === 0) return;

      const members = projectMembersByProject[projectId] ?? [];
      const existingTasks = projectTasksByProject[projectId] ?? [];
      const existingById = new Map(existingTasks.map((t) => [t.id, t]));
      const nowIso = new Date().toISOString();

      // Pre-assign IDs and track depth so intra-batch dependencies and 0->1->2 hierarchy resolve cleanly
      const preparedIds = drafts.map(() => makeId('prjt'));
      const titleToId = new Map<string, string>();
      const depthById = new Map<string, TaskDepth>();
      existingTasks.forEach((t) => {
        titleToId.set(t.title.trim().toLowerCase(), t.id);
        depthById.set(t.id, getTaskDepth(t, existingById));
      });
      drafts.forEach((d, idx) => titleToId.set(d.title.trim().toLowerCase(), preparedIds[idx]));

      const resolveParent = (d: AiProjectTaskDraft, selfId: string): { parentTaskId: string | null; depth: TaskDepth } => {
        const rawParentTitle = d.parentTitle?.trim().toLowerCase();
        if (!rawParentTitle) {
          depthById.set(selfId, 0);
          return { parentTaskId: null, depth: 0 };
        }
        const parentId = titleToId.get(rawParentTitle);
        if (!parentId || parentId === selfId) {
          depthById.set(selfId, 0);
          return { parentTaskId: null, depth: 0 };
        }
        const parentDepth = depthById.get(parentId) ?? 0;
        if (parentDepth >= MAX_TASK_DEPTH) {
          depthById.set(selfId, 0);
          return { parentTaskId: null, depth: 0 };
        }
        const depth = (parentDepth + 1) as TaskDepth;
        depthById.set(selfId, depth);
        return { parentTaskId: parentId, depth };
      };

      const resolvedHierarchies = drafts.map((d, idx) => resolveParent(d, preparedIds[idx]));
      const parentIdLookup = new Map<string, string | null>();
      existingTasks.forEach((t) => parentIdLookup.set(t.id, t.parentTaskId ?? null));
      preparedIds.forEach((id, idx) => parentIdLookup.set(id, resolvedHierarchies[idx].parentTaskId));

      const parentIdsInBatch = new Set<string>(
        resolvedHierarchies
          .map((h) => h.parentTaskId)
          .filter((pid): pid is string => Boolean(pid)),
      );

      const getAncestorIds = (selfId: string): Set<string> => {
        const ancestors = new Set<string>([selfId]);
        let curr = parentIdLookup.get(selfId) ?? null;
        while (curr && !ancestors.has(curr)) {
          ancestors.add(curr);
          curr = parentIdLookup.get(curr) ?? null;
        }
        return ancestors;
      };

      const resolveDeps = (d: AiProjectTaskDraft, selfId: string): string[] => {
        const forbidden = getAncestorIds(selfId);
        const ids: string[] = [];
        for (const depTitle of d.dependsOnTitles ?? []) {
          const found = titleToId.get(depTitle.trim().toLowerCase());
          if (found && !forbidden.has(found) && !ids.includes(found)) {
            ids.push(found);
          }
        }
        return ids.slice(0, 10);
      };

      const rawCreated: ProjectTask[] = drafts.map((d, idx) => {
        const selfId = preparedIds[idx];
        const hierarchy = resolvedHierarchies[idx];
        const isParent = parentIdsInBatch.has(selfId);
        const assignee = !isParent && d.assigneeMemberId ? members.find((m) => m.id === d.assigneeMemberId) : null;
        return {
          id: selfId,
          projectId,
          adminId: proj.adminId,
          memberIds: proj.memberIds,
          title: d.title.slice(0, 240),
          description: d.description.slice(0, 1000),
          roleTag: d.roleTag.slice(0, 60) || null,
          priority: d.priority,
          dueDate: isParent ? null : d.dueDate ?? null,
          dependsOnTaskIds: resolveDeps(d, selfId),
          parentTaskId: hierarchy.parentTaskId,
          depth: hierarchy.depth,
          assigneeMemberId: isParent ? null : assignee?.id ?? d.assigneeMemberId ?? null,
          assigneeName: isParent ? null : assignee?.name ?? d.assigneeName ?? null,
          assigneeLinkedUserId: isParent ? null : assignee?.linkedUserId ?? null,
          status: 'todo',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      });

      const ancestorPatches = computeParentAutoRollups([...existingTasks, ...rawCreated]);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p]));
      const created = rawCreated.map((t) =>
        applyParentRollupDemo(t, patchMap.get(t.id), currentUser.id, nowIso),
      );
      const existingPatches = ancestorPatches.filter((p) => existingById.has(p.taskId));

      if (mode === 'demo') {
        setProjectTasksByProject((prev) => ({
          ...prev,
          [projectId]: [
            ...(prev[projectId] ?? []).map((t) =>
              applyParentRollupDemo(t, patchMap.get(t.id), currentUser.id, nowIso),
            ),
            ...created,
          ],
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        created.forEach((taskDoc) => {
          const cleanDueDate =
            taskDoc.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(taskDoc.dueDate.trim())
              ? taskDoc.dueDate.trim().slice(0, 20)
              : null;
          batch.set(doc(db, 'projects', projectId, 'tasks', taskDoc.id), {
            projectId,
            adminId: proj.adminId,
            memberIds: proj.memberIds,
            title: taskDoc.title,
            description: taskDoc.description,
            roleTag: taskDoc.roleTag,
            priority: taskDoc.priority,
            dueDate: cleanDueDate,
            dependsOnTaskIds: taskDoc.dependsOnTaskIds ?? [],
            parentTaskId: taskDoc.parentTaskId ?? null,
            depth: taskDoc.depth ?? 0,
            assigneeMemberId: taskDoc.assigneeMemberId,
            assigneeName: taskDoc.assigneeName,
            assigneeLinkedUserId: taskDoc.assigneeLinkedUserId,
            status: 'todo',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        existingPatches.forEach((p) => {
          batch.update(
            doc(db, 'projects', projectId, 'tasks', p.taskId),
            buildParentRollupFirestoreUpdate(existingById.get(p.taskId), p, currentUser.id, nowIso),
          );
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `projects/${projectId}/tasks`);
      }
    },
    [currentUser, mode, projectMembersByProject, projectTasksByProject, projects],
  );

  const updateProjectTask = useCallback(
    async (
      projectId: string,
      taskId: string,
      patch: Partial<
        Pick<
          ProjectTask,
          | 'title'
          | 'description'
          | 'priority'
          | 'dueDate'
          | 'dependsOnTaskIds'
          | 'status'
          | 'assigneeMemberId'
          | 'assigneeName'
          | 'assigneeLinkedUserId'
          | 'submittedById'
          | 'submittedByName'
          | 'submittedAt'
          | 'acceptedById'
          | 'acceptedAt'
        >
      >,
    ) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can edit or reassign tasks.');
        return;
      }

      const existingTasks = projectTasksByProject[projectId] ?? [];
      const existingById = new Map(existingTasks.map((t) => [t.id, t]));
      const hasChildren = existingTasks.some((t) => t.parentTaskId === taskId);
      if (patch.status !== undefined && hasChildren) {
        toast.error('Parent tasks update automatically from their subtasks.');
        return;
      }

      const nowIso = new Date().toISOString();
      const effectivePatch = { ...patch };
      if (effectivePatch.dependsOnTaskIds !== undefined) {
        effectivePatch.dependsOnTaskIds = sanitizeProjectTaskDependencies({
          taskId,
          candidateDepIds: effectivePatch.dependsOnTaskIds,
          tasks: existingTasks,
        });
      }
      if (hasChildren) {
        delete effectivePatch.dueDate;
        delete effectivePatch.assigneeMemberId;
        delete effectivePatch.assigneeName;
        delete effectivePatch.assigneeLinkedUserId;
        if (Object.keys(effectivePatch).length === 0) {
          toast.error('Parent tasks inherit due date & performers from their subtasks.');
          return;
        }
      }
      if (effectivePatch.status === 'done') {
        effectivePatch.acceptedById = effectivePatch.acceptedById ?? currentUser.id;
        effectivePatch.acceptedAt = effectivePatch.acceptedAt ?? nowIso;
      } else if (effectivePatch.status === 'todo') {
        effectivePatch.submittedById = null;
        effectivePatch.submittedByName = null;
        effectivePatch.submittedAt = null;
        effectivePatch.acceptedById = null;
        effectivePatch.acceptedAt = null;
      }

      const simulated = existingTasks.map((t) =>
        t.id === taskId ? { ...t, ...effectivePatch, updatedAt: nowIso } : t,
      );
      const ancestorPatches = computeParentAutoRollups(simulated);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p]));

      if (mode === 'demo') {
        setProjectTasksByProject((prev) => ({
          ...prev,
          [projectId]: (prev[projectId] ?? []).map((t) => {
            if (t.id === taskId) {
              return applyParentRollupDemo(
                { ...t, ...effectivePatch, updatedAt: nowIso },
                patchMap.get(t.id),
                currentUser.id,
                nowIso,
              );
            }
            return applyParentRollupDemo(t, patchMap.get(t.id), currentUser.id, nowIso);
          }),
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        const targetPatch = patchMap.get(taskId);
        const directFirestorePatch: Record<string, unknown> = {
          ...effectivePatch,
          ...(targetPatch
            ? {
                dueDate: targetPatch.nextDueDate,
                ...(targetPatch.clearAssignee
                  ? { assigneeMemberId: null, assigneeName: null, assigneeLinkedUserId: null }
                  : {}),
              }
            : {}),
          updatedAt: serverTimestamp(),
        };
        batch.update(doc(db, 'projects', projectId, 'tasks', taskId), directFirestorePatch);
        ancestorPatches
          .filter((p) => p.taskId !== taskId)
          .forEach((p) => {
            batch.update(
              doc(db, 'projects', projectId, 'tasks', p.taskId),
              buildParentRollupFirestoreUpdate(existingById.get(p.taskId), p, currentUser.id, nowIso),
            );
          });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}/tasks/${taskId}`);
      }
    },
    [currentUser, mode, projectTasksByProject, projects],
  );

  const submitProjectTask = useCallback(
    async (projectId: string, taskId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      const tasks = projectTasksByProject[projectId] ?? [];
      const task = tasks.find((t) => t.id === taskId);
      if (!proj || !task || !currentUser) return;

      const isAdmin = proj.adminId === currentUser.id;
      const { metaById } = analyzeProjectTasksGTD(tasks, {
        viewerUserId: currentUser.id,
        viewerIsAdmin: isAdmin,
      });
      const meta = metaById[task.id];
      const isBlocked = Boolean(meta?.isBlocked);
      const hasChildren = Boolean(meta?.hasChildren);
      if (!canUserSubmitProjectTask(task, currentUser.id, isAdmin, isBlocked, hasChildren)) {
        toast.error(
          hasChildren
            ? 'Parent tasks complete automatically when all subtasks finish.'
            : isBlocked
            ? 'Finish prerequisite tasks before submitting this task.'
            : 'You can only submit your own ready tasks.',
        );
        return;
      }

      const nowIso = new Date().toISOString();
      if (mode === 'demo') {
        setProjectTasksByProject((prev) => ({
          ...prev,
          [projectId]: (prev[projectId] ?? []).map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'submitted',
                  submittedById: currentUser.id,
                  submittedByName: currentUser.name,
                  submittedAt: nowIso,
                  updatedAt: nowIso,
                }
              : t,
          ),
        }));
        return;
      }

      try {
        await updateDoc(doc(db, 'projects', projectId, 'tasks', taskId), {
          status: 'submitted',
          submittedById: currentUser.id,
          submittedByName: currentUser.name.slice(0, 100),
          submittedAt: nowIso,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}/tasks/${taskId}`);
      }
    },
    [currentUser, mode, projectTasksByProject, projects],
  );

  const acceptProjectTask = useCallback(
    async (projectId: string, taskId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can accept submitted tasks.');
        return;
      }

      const existingTasks = projectTasksByProject[projectId] ?? [];
      if (existingTasks.some((t) => t.parentTaskId === taskId)) {
        toast.error('Parent tasks complete automatically when all subtasks are accepted.');
        return;
      }

      const existingById = new Map(existingTasks.map((t) => [t.id, t]));
      const nowIso = new Date().toISOString();
      const simulated = existingTasks.map((t) =>
        t.id === taskId ? { ...t, status: 'done' as const } : t,
      );
      const ancestorPatches = computeParentAutoRollups(simulated);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p]));

      if (mode === 'demo') {
        setProjectTasksByProject((prev) => ({
          ...prev,
          [projectId]: (prev[projectId] ?? []).map((t) => {
            if (t.id === taskId) {
              return {
                ...t,
                status: 'done',
                acceptedById: currentUser.id,
                acceptedAt: nowIso,
                updatedAt: nowIso,
              };
            }
            return applyParentRollupDemo(t, patchMap.get(t.id), currentUser.id, nowIso);
          }),
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'projects', projectId, 'tasks', taskId), {
          status: 'done',
          acceptedById: currentUser.id,
          acceptedAt: nowIso,
          updatedAt: serverTimestamp(),
        });
        ancestorPatches.forEach((p) => {
          batch.update(
            doc(db, 'projects', projectId, 'tasks', p.taskId),
            buildParentRollupFirestoreUpdate(existingById.get(p.taskId), p, currentUser.id, nowIso),
          );
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}/tasks/${taskId}`);
      }
    },
    [currentUser, mode, projectTasksByProject, projects],
  );

  const returnProjectTaskToTodo = useCallback(
    async (projectId: string, taskId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can send a submission back.');
        return;
      }

      const existingTasks = projectTasksByProject[projectId] ?? [];
      if (existingTasks.some((t) => t.parentTaskId === taskId)) {
        return;
      }

      const existingById = new Map(existingTasks.map((t) => [t.id, t]));
      const nowIso = new Date().toISOString();
      const simulated = existingTasks.map((t) =>
        t.id === taskId ? { ...t, status: 'todo' as const } : t,
      );
      const ancestorPatches = computeParentAutoRollups(simulated);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p]));

      if (mode === 'demo') {
        setProjectTasksByProject((prev) => ({
          ...prev,
          [projectId]: (prev[projectId] ?? []).map((t) => {
            if (t.id === taskId) {
              return {
                ...t,
                status: 'todo',
                submittedById: null,
                submittedByName: null,
                submittedAt: null,
                acceptedById: null,
                acceptedAt: null,
                updatedAt: nowIso,
              };
            }
            return applyParentRollupDemo(t, patchMap.get(t.id), currentUser.id, nowIso);
          }),
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'projects', projectId, 'tasks', taskId), {
          status: 'todo',
          submittedById: null,
          submittedByName: null,
          submittedAt: null,
          acceptedById: null,
          acceptedAt: null,
          updatedAt: serverTimestamp(),
        });
        ancestorPatches.forEach((p) => {
          batch.update(
            doc(db, 'projects', projectId, 'tasks', p.taskId),
            buildParentRollupFirestoreUpdate(existingById.get(p.taskId), p, currentUser.id, nowIso),
          );
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}/tasks/${taskId}`);
      }
    },
    [currentUser, mode, projectTasksByProject, projects],
  );

  const completeProjectTask = useCallback(
    async (projectId: string, taskId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      const existingTasks = projectTasksByProject[projectId] ?? [];
      const task = existingTasks.find((t) => t.id === taskId);
      if (!proj || !task || !currentUser) return;

      const hasChildren = existingTasks.some((t) => t.parentTaskId === taskId);
      if (hasChildren) {
        toast.error('Parent tasks complete automatically when all subtasks finish.');
        return;
      }

      const isAdmin = proj.adminId === currentUser.id;
      if (isAdmin) {
        await acceptProjectTask(projectId, taskId);
        return;
      }
      if (!canUserCompleteProjectTask(task, currentUser.id, false, false, false)) {
        toast.error('You can only submit your own assigned or unassigned tasks.');
        return;
      }
      await submitProjectTask(projectId, taskId);
    },
    [acceptProjectTask, currentUser, projectTasksByProject, projects, submitProjectTask],
  );

  const deleteProjectTask = useCallback(
    async (projectId: string, taskId: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser || proj.adminId !== currentUser.id) {
        toast.error('Only the project Admin can delete tasks.');
        return;
      }

      const tasks = projectTasksByProject[projectId] ?? [];
      const existingById = new Map(tasks.map((t) => [t.id, t]));
      const descendantIds = collectDescendantTaskIds(taskId, tasks);
      const idsToDelete = new Set([taskId, ...descendantIds]);
      const remaining = tasks.filter((t) => !idsToDelete.has(t.id));
      const ancestorPatches = computeParentAutoRollups(remaining);
      const patchMap = new Map(ancestorPatches.map((p) => [p.taskId, p]));
      const nowIso = new Date().toISOString();

      if (mode === 'demo') {
        setProjectTasksByProject((prev) => ({
          ...prev,
          [projectId]: (prev[projectId] ?? [])
            .filter((t) => !idsToDelete.has(t.id))
            .map((t) => {
              const cleanedDeps = t.dependsOnTaskIds?.some((depId) => idsToDelete.has(depId))
                ? { ...t, dependsOnTaskIds: t.dependsOnTaskIds.filter((depId) => !idsToDelete.has(depId)) }
                : t;
              return applyParentRollupDemo(cleanedDeps, patchMap.get(t.id), currentUser.id, nowIso);
            }),
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        idsToDelete.forEach((id) => {
          batch.delete(doc(db, 'projects', projectId, 'tasks', id));
        });
        ancestorPatches.forEach((p) => {
          batch.update(
            doc(db, 'projects', projectId, 'tasks', p.taskId),
            buildParentRollupFirestoreUpdate(existingById.get(p.taskId), p, currentUser.id, nowIso),
          );
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}/tasks/${taskId}`);
      }
    },
    [currentUser, mode, projectTasksByProject, projects],
  );

  const sendProjectMessage = useCallback(
    async (projectId: string, text: string) => {
      const proj = projects.find((p) => p.id === projectId);
      if (!proj || !currentUser) return;
      const cleanText = text.trim().slice(0, 2000);
      if (!cleanText) return;

      const msgId = makeId('msg');
      const nowIso = new Date().toISOString();

      if (mode === 'demo') {
        setProjectMessagesByProject((prev) => ({
          ...prev,
          [projectId]: [
            ...(prev[projectId] ?? []),
            {
              id: msgId,
              projectId,
              adminId: proj.adminId,
              memberIds: proj.memberIds,
              senderId: currentUser.id,
              senderName: currentUser.name,
              text: cleanText,
              createdAt: nowIso,
            },
          ],
        }));
        return;
      }

      try {
        await setDoc(doc(db, 'projects', projectId, 'messages', msgId), {
          projectId,
          adminId: proj.adminId,
          memberIds: proj.memberIds,
          senderId: currentUser.id,
          senderName: currentUser.name.slice(0, 100),
          text: cleanText,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `projects/${projectId}/messages/${msgId}`);
      }
    },
    [currentUser, mode, projects],
  );

  const value: TrackFlowContextValue = {
    mode,
    authError,
    darkMode,
    toggleDarkMode,
    currentUser,
    personalTasks,
    sortedPersonalTasks,
    personalTaskMetaById,
    networkPeople,
    networkWorkloads,
    networkRequests,
    incomingNetworkRequests,
    outgoingNetworkRequests,
    directMessages,
    publicProfiles,
    selfWorkload,
    projects,
    projectInvites,
    incomingProjectInvites,
    outgoingProjectInvites,
    projectMembersByProject,
    projectTasksByProject,
    projectMessagesByProject,
    signInWithGoogle,
    enterDemoMode,
    signOut,
    savePersonalTaskDrafts,
    addManualPersonalTask,
    addManualPersonalTaskTree,
    togglePersonalTaskDone,
    togglePersonalTaskStar,
    updatePersonalTaskAlarm,
    deletePersonalTask,
    findRegisteredUserByEmail,
    sendNetworkRequest,
    acceptNetworkRequest,
    declineNetworkRequest,
    cancelNetworkRequest,
    removeNetworkPerson,
    sendDirectMessage,
    updateProfile,
    createProject,
    deleteProject,
    sendProjectInvite,
    acceptProjectInvite,
    declineProjectInvite,
    cancelProjectInvite,
    removeProjectMember,
    addProjectTaskManual,
    confirmProjectTaskDrafts,
    updateProjectTask,
    submitProjectTask,
    acceptProjectTask,
    returnProjectTaskToTodo,
    completeProjectTask,
    deleteProjectTask,
    sendProjectMessage,
  };

  return <TrackFlowContext.Provider value={value}>{children}</TrackFlowContext.Provider>;
}

export function useTrackFlow(): TrackFlowContextValue {
  const ctx = useContext(TrackFlowContext);
  if (!ctx) {
    throw new Error('useTrackFlow must be used inside TrackFlowProvider');
  }
  return ctx;
}
