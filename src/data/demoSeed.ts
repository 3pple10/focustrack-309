import type {
  DirectMessage,
  NetworkPerson,
  NetworkRequest,
  PersonalTask,
  Project,
  ProjectInvite,
  ProjectMember,
  ProjectMessage,
  ProjectTask,
  PublicProfile,
  UserAccount,
} from '../types/trackflow';
import { calculateWorkloadPct, getWorkloadStatus } from '../utils/workload';
import { buildConversationId } from '../utils/networkDirectory';
import { buildProjectInviteId } from '../utils/projectPermissions';
import { computeDueDateFromDays } from '../utils/gtd';

export interface DemoSeedTemplatePerson {
  key: string;
  name: string;
  email: string;
  roleLabel: string;
  skills: string[];
  basePersonalTasks: number;
}

export const PRESET_DEMO_PEOPLE: DemoSeedTemplatePerson[] = [
  {
    key: 'shubho',
    name: 'Shubho',
    email: 'shubho@trackflow.demo',
    roleLabel: 'UX Designer',
    skills: ['UX Designer', 'UI Design', 'Wireframing', 'Figma'],
    basePersonalTasks: 1, // 15% Free
  },
  {
    key: 'tanjil',
    name: 'Tanjil',
    email: 'tanjil@trackflow.demo',
    roleLabel: 'Coder',
    skills: ['Coder', 'React', 'TypeScript', 'Frontend'],
    basePersonalTasks: 1, // 15% Free
  },
  {
    key: 'pedro',
    name: 'Pedro',
    email: 'pedro@trackflow.demo',
    roleLabel: 'Manager',
    skills: ['Manager', 'Planning', 'Coordination', 'QA'],
    basePersonalTasks: 2, // 30% Free
  },
  {
    key: 'tanvir',
    name: 'Tanvir',
    email: 'tanvir@trackflow.demo',
    roleLabel: 'Backend Coder',
    skills: ['Coder', 'Backend', 'Node.js', 'Database'],
    basePersonalTasks: 3, // 45% Medium
  },
  {
    key: 'saimoon',
    name: 'Saimoon',
    email: 'saimoon@trackflow.demo',
    roleLabel: 'QA & DevOps',
    skills: ['QA', 'Testing', 'Deployment', 'Security'],
    basePersonalTasks: 4, // 60% Medium
  },
  {
    key: 'nasar',
    name: 'Nasar',
    email: 'nasar@trackflow.demo',
    roleLabel: 'Full Stack Coder',
    skills: ['Coder', 'Architecture', 'API', 'Frontend'],
    basePersonalTasks: 5, // 75% Busy
  },
];

export const EXTRA_DEMO_DIRECTORY_ACCOUNTS: DemoSeedTemplatePerson[] = [
  {
    key: 'ayesha',
    name: 'Ayesha',
    email: 'ayesha@trackflow.demo',
    roleLabel: 'Product Designer',
    skills: ['Product Design', 'Figma', 'Research'],
    basePersonalTasks: 1,
  },
  {
    key: 'rifat',
    name: 'Rifat',
    email: 'rifat@trackflow.demo',
    roleLabel: 'Mobile Developer',
    skills: ['React Native', 'TypeScript', 'Mobile'],
    basePersonalTasks: 2,
  },
];

export function buildDemoDirectoryProfiles(nowIso: string): {
  publicProfilesById: Record<string, PublicProfile>;
  emailByUid: Record<string, string>;
} {
  const allAccounts = [...PRESET_DEMO_PEOPLE, ...EXTRA_DEMO_DIRECTORY_ACCOUNTS];
  const publicProfilesById: Record<string, PublicProfile> = {};
  const emailByUid: Record<string, string> = {};

  for (const person of allAccounts) {
    const uid = `demo_uid_${person.key}`;
    const workloadPct = calculateWorkloadPct(person.basePersonalTasks);
    publicProfilesById[uid] = {
      id: uid,
      name: person.name,
      roleLabel: person.roleLabel,
      skills: person.skills,
      activeTaskCount: person.basePersonalTasks,
      workloadPct,
      workloadStatus: getWorkloadStatus(workloadPct),
      isDiscoverable: true,
      updatedAt: nowIso,
    };
    emailByUid[uid] = person.email;
  }

  return { publicProfilesById, emailByUid };
}

export function buildDemoNetworkPeople(ownerId: string, nowIso: string): NetworkPerson[] {
  return PRESET_DEMO_PEOPLE.map((person) => ({
    id: `demo_${person.key}_${ownerId.slice(0, 12)}`,
    ownerId,
    name: person.name,
    email: person.email,
    roleLabel: person.roleLabel,
    skills: person.skills,
    basePersonalTasks: person.basePersonalTasks,
    linkedUserId: `demo_uid_${person.key}`,
    isDemo: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

export function createDemoWorkspaceSeed(now = new Date()): {
  user: UserAccount;
  personalTasks: PersonalTask[];
  networkPeople: NetworkPerson[];
  networkRequests: NetworkRequest[];
  directMessages: DirectMessage[];
  publicProfilesById: Record<string, PublicProfile>;
  demoEmailByUid: Record<string, string>;
  projects: Project[];
  projectInvites: ProjectInvite[];
  projectMembers: ProjectMember[];
  projectTasks: ProjectTask[];
  projectMessages: ProjectMessage[];
} {
  const nowIso = now.toISOString();
  const todayStr = nowIso.slice(0, 10);
  const demoUid = 'demo_user_trackflow';

  const user: UserAccount = {
    id: demoUid,
    name: 'Tanbir Hasan',
    email: 'demo@trackflow.app',
    photoUrl: null,
    age: 26,
    gender: 'Male',
    roleLabel: 'Frontend Developer',
    skills: ['React', 'TypeScript', 'Frontend'],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const allDemoPeople = buildDemoNetworkPeople(demoUid, nowIso);
  // Start Demo Workspace with 3 connected teammates so the rest can be discovered & added in Network
  const networkPeople = allDemoPeople.slice(0, 3);
  const { publicProfilesById, emailByUid: demoEmailByUid } = buildDemoDirectoryProfiles(nowIso);
  publicProfilesById[demoUid] = {
    id: demoUid,
    name: user.name,
    roleLabel: user.roleLabel ?? 'Frontend Developer',
    skills: user.skills ?? ['React', 'TypeScript', 'Frontend'],
    activeTaskCount: 2,
    workloadPct: calculateWorkloadPct(2),
    workloadStatus: getWorkloadStatus(calculateWorkloadPct(2)),
    isDiscoverable: true,
    updatedAt: nowIso,
  };

  const personalTasks: PersonalTask[] = [
    {
      id: 'pt_demo_1',
      userId: demoUid,
      title: 'Review sprint priorities & client brief',
      notes: 'Focus on deliverables due before noon',
      scheduledTime: '09:30',
      scheduledDate: todayStr,
      priority: 'high',
      starred: true,
      alarmTime: null,
      alarmTriggered: false,
      status: 'active',
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'pt_demo_2',
      userId: demoUid,
      title: 'Sync with design and engineering team',
      notes: 'Check blockers before afternoon build',
      scheduledTime: '14:00',
      scheduledDate: todayStr,
      priority: 'medium',
      starred: false,
      alarmTime: null,
      alarmTriggered: false,
      status: 'active',
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const demoProjId = 'proj_demo_launch';
  const demoLaunchMemberIds = [demoUid, 'demo_uid_shubho', 'demo_uid_tanjil', 'demo_uid_pedro'];
  const projects: Project[] = [
    {
      id: demoProjId,
      name: 'TrackFlow Mobile Companion',
      description: 'Clean responsive launch checklist with design, coding, and QA coordination.',
      adminId: demoUid,
      adminName: user.name,
      memberIds: demoLaunchMemberIds,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const projectMembers: ProjectMember[] = [
    {
      id: 'pm_admin',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      networkPersonId: null,
      linkedUserId: demoUid,
      name: user.name,
      email: user.email,
      roleTitle: 'Admin & Owner',
      skills: ['Management', 'Product'],
      isProjectAdmin: true,
      createdAt: nowIso,
    },
    {
      id: 'pm_shubho',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      networkPersonId: networkPeople[0].id,
      linkedUserId: 'demo_uid_shubho',
      name: 'Shubho',
      email: networkPeople[0].email,
      roleTitle: 'UX Designer',
      skills: networkPeople[0].skills,
      isProjectAdmin: false,
      createdAt: nowIso,
    },
    {
      id: 'pm_tanjil',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      networkPersonId: networkPeople[1].id,
      linkedUserId: 'demo_uid_tanjil',
      name: 'Tanjil',
      email: networkPeople[1].email,
      roleTitle: 'Coder',
      skills: networkPeople[1].skills,
      isProjectAdmin: false,
      createdAt: nowIso,
    },
    {
      id: 'pm_pedro',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      networkPersonId: networkPeople[2].id,
      linkedUserId: 'demo_uid_pedro',
      name: 'Pedro',
      email: networkPeople[2].email,
      roleTitle: 'Manager',
      skills: networkPeople[2].skills,
      isProjectAdmin: false,
      createdAt: nowIso,
    },
  ];

  const projectTasks: ProjectTask[] = [
    {
      id: 'prjt_demo_1',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Design responsive mobile navigation wireframes',
      description: 'Prepare minimal light & dark navigation frames',
      roleTag: 'UX Designer',
      priority: 'high',
      dueDate: computeDueDateFromDays(1, now),
      dependsOnTaskIds: [],
      parentTaskId: null,
      depth: 0,
      assigneeMemberId: 'pm_shubho',
      assigneeName: 'Shubho',
      assigneeLinkedUserId: 'demo_uid_shubho',
      status: 'submitted',
      submittedById: 'demo_uid_shubho',
      submittedByName: 'Shubho',
      submittedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_demo_2',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Build task list API integration & state hooks',
      description: 'Connect real-time Firestore task updates after navigation wireframes are accepted',
      roleTag: 'Coder',
      priority: 'medium',
      dueDate: computeDueDateFromDays(3, now),
      dependsOnTaskIds: ['prjt_demo_1'],
      parentTaskId: null,
      depth: 0,
      assigneeMemberId: 'pm_tanjil',
      assigneeName: 'Tanjil',
      assigneeLinkedUserId: 'demo_uid_tanjil',
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_demo_3',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Confirm release QA checklist & owner sign-offs',
      description: 'Prepare release sign-off criteria with no blocking dependencies',
      roleTag: 'Manager',
      priority: 'high',
      dueDate: computeDueDateFromDays(2, now),
      dependsOnTaskIds: [],
      parentTaskId: null,
      depth: 0,
      assigneeMemberId: 'pm_pedro',
      assigneeName: 'Pedro',
      assigneeLinkedUserId: 'demo_uid_pedro',
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_demo_report',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Assessor Report',
      description: 'Complete structured project assessor report (completes after subtasks are accepted)',
      roleTag: 'Manager',
      priority: 'medium',
      dueDate: computeDueDateFromDays(5, now),
      dependsOnTaskIds: [],
      parentTaskId: null,
      depth: 0,
      assigneeMemberId: 'pm_pedro',
      assigneeName: 'Pedro',
      assigneeLinkedUserId: 'demo_uid_pedro',
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_demo_report_title',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Give the Title',
      description: 'Define concise executive title for the assessor report',
      roleTag: 'UX Designer',
      priority: 'medium',
      dueDate: computeDueDateFromDays(2, now),
      dependsOnTaskIds: [],
      parentTaskId: 'prjt_demo_report',
      depth: 1,
      assigneeMemberId: 'pm_shubho',
      assigneeName: 'Shubho',
      assigneeLinkedUserId: 'demo_uid_shubho',
      status: 'done',
      submittedById: 'demo_uid_shubho',
      submittedByName: 'Shubho',
      submittedAt: nowIso,
      acceptedById: demoUid,
      acceptedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_demo_report_desc',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Description',
      description: 'Write the main report body across two focused sections',
      roleTag: 'Coder',
      priority: 'high',
      dueDate: computeDueDateFromDays(4, now),
      dependsOnTaskIds: [],
      parentTaskId: 'prjt_demo_report',
      depth: 1,
      assigneeMemberId: 'pm_tanjil',
      assigneeName: 'Tanjil',
      assigneeLinkedUserId: 'demo_uid_tanjil',
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_demo_report_sec1',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Section 1: Technical Scope',
      description: 'Document architecture, Firestore data flow, and offline behavior',
      roleTag: 'Coder',
      priority: 'high',
      dueDate: computeDueDateFromDays(2, now),
      dependsOnTaskIds: [],
      parentTaskId: 'prjt_demo_report_desc',
      depth: 2,
      assigneeMemberId: 'pm_tanjil',
      assigneeName: 'Tanjil',
      assigneeLinkedUserId: 'demo_uid_tanjil',
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_demo_report_sec2',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      title: 'Section 2: QA Risks & Sign-off',
      description: 'Summarize release verification results and open risks',
      roleTag: 'Manager',
      priority: 'medium',
      dueDate: computeDueDateFromDays(3, now),
      dependsOnTaskIds: [],
      parentTaskId: 'prjt_demo_report_desc',
      depth: 2,
      assigneeMemberId: 'pm_pedro',
      assigneeName: 'Pedro',
      assigneeLinkedUserId: 'demo_uid_pedro',
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const projectMessages: ProjectMessage[] = [
    {
      id: 'msg_demo_1',
      projectId: demoProjId,
      adminId: demoUid,
      memberIds: demoLaunchMemberIds,
      senderId: demoUid,
      senderName: user.name,
      text: 'Welcome team! Try the AI Planner inside Tasks to auto-assign work by lowest workload.',
      createdAt: nowIso,
    },
  ];

  const demoInvitedProjectId = 'proj_demo_portal';
  const projectInvites: ProjectInvite[] = [
    {
      id: buildProjectInviteId(demoInvitedProjectId, demoUid),
      projectId: demoInvitedProjectId,
      projectName: 'Client Portal v2',
      projectDescription: 'Customer onboarding portal with role-based permissions and live status updates.',
      adminId: 'demo_uid_rifat',
      adminName: 'Rifat',
      inviteeId: demoUid,
      inviteeName: user.name,
      inviteeRoleTitle: 'Frontend Developer',
      inviteeSkills: ['React', 'TypeScript'],
      networkPersonId: null,
      participantIds: ['demo_uid_rifat', demoUid],
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const networkRequests: NetworkRequest[] = [
    {
      id: 'nreq_demo_saimoon',
      senderId: 'demo_uid_saimoon',
      senderName: 'Saimoon',
      senderRoleLabel: 'QA & DevOps',
      senderSkills: ['QA', 'Testing', 'Deployment', 'Security'],
      receiverId: demoUid,
      receiverName: user.name,
      receiverRoleLabel: 'Owner',
      receiverSkills: ['Management', 'Product'],
      participantIds: ['demo_uid_saimoon', demoUid],
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const shubhoConvoId = buildConversationId(demoUid, 'demo_uid_shubho');
  const directMessages: DirectMessage[] = [
    {
      id: 'dm_demo_1',
      conversationId: shubhoConvoId,
      participantIds: [demoUid, 'demo_uid_shubho'].sort(),
      senderId: 'demo_uid_shubho',
      senderName: 'Shubho',
      recipientId: demoUid,
      text: 'Hey Tanbir! I finished the first draft of the mobile navigation frames.',
      createdAt: new Date(now.getTime() - 1000 * 60 * 12).toISOString(),
    },
    {
      id: 'dm_demo_2',
      conversationId: shubhoConvoId,
      participantIds: [demoUid, 'demo_uid_shubho'].sort(),
      senderId: demoUid,
      senderName: user.name,
      recipientId: 'demo_uid_shubho',
      text: 'Awesome, looking at them right after the sprint review!',
      createdAt: new Date(now.getTime() - 1000 * 60 * 5).toISOString(),
    },
  ];

  return {
    user,
    personalTasks,
    networkPeople,
    networkRequests,
    directMessages,
    publicProfilesById,
    demoEmailByUid,
    projects,
    projectInvites,
    projectMembers,
    projectTasks,
    projectMessages,
  };
}

export function createDemoInvitedProjectBundle(
  invitee: { id: string; name: string; email: string },
  nowIso: string,
): {
  project: Project;
  members: ProjectMember[];
  tasks: ProjectTask[];
  messages: ProjectMessage[];
} {
  const projectId = 'proj_demo_portal';
  const adminId = 'demo_uid_rifat';
  const memberIds = [adminId, 'demo_uid_ayesha', invitee.id];
  const joinerMemberId = `pm_${invitee.id.slice(0, 12)}`;

  const project: Project = {
    id: projectId,
    name: 'Client Portal v2',
    description: 'Customer onboarding portal with role-based permissions and live status updates.',
    adminId,
    adminName: 'Rifat',
    memberIds,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const members: ProjectMember[] = [
    {
      id: 'pm_portal_rifat',
      projectId,
      adminId,
      memberIds,
      networkPersonId: null,
      linkedUserId: adminId,
      name: 'Rifat',
      email: 'rifat@trackflow.demo',
      roleTitle: 'Admin & Owner',
      skills: ['React Native', 'TypeScript', 'Mobile'],
      isProjectAdmin: true,
      createdAt: nowIso,
    },
    {
      id: 'pm_portal_ayesha',
      projectId,
      adminId,
      memberIds,
      networkPersonId: null,
      linkedUserId: 'demo_uid_ayesha',
      name: 'Ayesha',
      email: 'ayesha@trackflow.demo',
      roleTitle: 'Product Designer',
      skills: ['Product Design', 'Figma', 'Research'],
      isProjectAdmin: false,
      createdAt: nowIso,
    },
    {
      id: joinerMemberId,
      projectId,
      adminId,
      memberIds,
      networkPersonId: null,
      linkedUserId: invitee.id,
      name: invitee.name,
      email: invitee.email,
      roleTitle: 'Frontend Developer',
      skills: ['React', 'TypeScript'],
      isProjectAdmin: false,
      createdAt: nowIso,
    },
  ];

  const baseNow = new Date(nowIso);
  const tasks: ProjectTask[] = [
    {
      id: 'prjt_portal_1',
      projectId,
      adminId,
      memberIds,
      title: 'Design onboarding welcome screen',
      description: 'Finalize empty state and CTA contrast in Figma',
      roleTag: 'Product Designer',
      priority: 'high',
      dueDate: computeDueDateFromDays(1, baseNow),
      dependsOnTaskIds: [],
      parentTaskId: null,
      depth: 0,
      assigneeMemberId: 'pm_portal_ayesha',
      assigneeName: 'Ayesha',
      assigneeLinkedUserId: 'demo_uid_ayesha',
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_portal_2',
      projectId,
      adminId,
      memberIds,
      title: 'Implement onboarding status stepper',
      description: 'Parent deliverable composed of UI wiring and validation',
      roleTag: 'Frontend Developer',
      priority: 'high',
      dueDate: computeDueDateFromDays(2, baseNow),
      dependsOnTaskIds: [],
      parentTaskId: null,
      depth: 0,
      assigneeMemberId: joinerMemberId,
      assigneeName: invitee.name,
      assigneeLinkedUserId: invitee.id,
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_portal_2_sub',
      projectId,
      adminId,
      memberIds,
      title: 'Stepper state & step progress',
      description: 'Track active and completed step transitions',
      roleTag: 'Frontend Developer',
      priority: 'high',
      dueDate: computeDueDateFromDays(2, baseNow),
      dependsOnTaskIds: [],
      parentTaskId: 'prjt_portal_2',
      depth: 1,
      assigneeMemberId: joinerMemberId,
      assigneeName: invitee.name,
      assigneeLinkedUserId: invitee.id,
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_portal_2_sec1',
      projectId,
      adminId,
      memberIds,
      title: 'Wire email & validation states',
      description: 'Handle inline error messages for customer onboarding fields',
      roleTag: 'Frontend Developer',
      priority: 'high',
      dueDate: computeDueDateFromDays(1, baseNow),
      dependsOnTaskIds: [],
      parentTaskId: 'prjt_portal_2_sub',
      depth: 2,
      assigneeMemberId: joinerMemberId,
      assigneeName: invitee.name,
      assigneeLinkedUserId: invitee.id,
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'prjt_portal_3',
      projectId,
      adminId,
      memberIds,
      title: 'Verify responsive form validation',
      description: 'Run final QA after onboarding screen and stepper are accepted',
      roleTag: 'QA',
      priority: 'medium',
      dueDate: computeDueDateFromDays(4, baseNow),
      dependsOnTaskIds: ['prjt_portal_1', 'prjt_portal_2'],
      parentTaskId: null,
      depth: 0,
      assigneeMemberId: null,
      assigneeName: null,
      assigneeLinkedUserId: null,
      status: 'todo',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const messages: ProjectMessage[] = [
    {
      id: 'msg_portal_1',
      projectId,
      adminId,
      memberIds,
      senderId: adminId,
      senderName: 'Rifat',
      text: 'Welcome aboard! Check Project Tasks to see what is assigned to you and mark your tasks done when finished.',
      createdAt: nowIso,
    },
  ];

  return { project, members, tasks, messages };
}
