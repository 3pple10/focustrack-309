import fs from 'node:fs';
import path from 'node:path';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';
import type {
  AiOrganizedTaskDraft,
  AiProjectTaskDraft,
  ProjectAiConversationSummary,
  TaskDepth,
  TaskPriority,
  WorkloadStatus,
} from '../../src/types/trackflow.ts';
import {
  getWorkloadStatus,
  pickBestAssigneeByWorkload,
  sortPersonalTasksForDisplay,
  type AssigneeCandidate,
} from '../../src/utils/workload.ts';

export interface ApiRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer | string>;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end?: () => void;
}

function getFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId || 'alien-harbor-hw2pc';
  } catch {
    return 'alien-harbor-hw2pc';
  }
}
const FIREBASE_PROJECT_ID = getFirebaseProjectId();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractReadableError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'AI request failed.');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // Plain text error
  }
  return raw;
}

function parseJsonSafely<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        const parsed = JSON.parse(req.body.toString('utf8'));
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    }
    if (typeof req.body === 'object') {
      return req.body as Record<string, unknown>;
    }
  }

  if (typeof req[Symbol.asyncIterator] === 'function') {
    try {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req as AsyncIterable<Buffer | string>) {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        total += buf.length;
        if (total > 1024 * 1024) break;
        chunks.push(buf);
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  return {};
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Omit<GenerateContentParameters, 'model'>,
): Promise<{ response: GenerateContentResponse; modelUsed: string; latencyMs: number }> {
  const startedAt = Date.now();
  const attempts: Array<{ model: string; thinkingLevel: ThinkingLevel; timeoutMs: number }> = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 24000 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 30000 },
  ];

  const attemptErrors: string[] = [];
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinkingLevel, timeoutMs } = attempts[i];
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          ...params,
          model,
          config: {
            ...params.config,
            thinkingConfig: { thinkingLevel },
          },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Model ${model} timed out after ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]);
      return { response, modelUsed: model, latencyMs: Date.now() - startedAt };
    } catch (err) {
      const readable = extractReadableError(err);
      attemptErrors.push(`${model}: ${readable}`);
      const msg = readable.toLowerCase();
      const isAuthOrConfigFatal =
        msg.includes('api_key') ||
        msg.includes('api key') ||
        msg.includes('401') ||
        msg.includes('403') ||
        msg.includes('permission_denied');
      if (isAuthOrConfigFatal) {
        throw err;
      }
      if (i === attempts.length - 1) {
        throw new Error(attemptErrors.join(' | '));
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw new Error(attemptErrors.join(' | ') || 'Gemini AI request failed.');
}

function normalizePriority(value: unknown): TaskPriority {
  const str = String(value ?? '').toLowerCase();
  if (str === 'high' || str === 'urgent' || str === 'critical') return 'high';
  if (str === 'low') return 'low';
  return 'medium';
}

function normalizeTimeHHMM(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(trimmed);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export async function handleHealth(_req: ApiRequest, res: ApiResponse): Promise<void> {
  res.status(200).json({
    ok: true,
    service: 'trackflow',
    env: process.env.NODE_ENV || 'production',
    firebaseProjectId: FIREBASE_PROJECT_ID,
  });
}

export async function handleOrganizeTasks(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    const statusRes = res.status(204);
    if (statusRes.end) {
      statusRes.end();
    } else {
      statusRes.json({});
    }
    return;
  }
  if (req.method && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
    const currentLocalTime =
      typeof body.currentLocalTime === 'string' ? body.currentLocalTime.slice(0, 60) : new Date().toISOString();

    if (!text) {
      res.status(400).json({ error: 'Please type or speak at least one task first.' });
      return;
    }

    const ai = getGeminiClient();
    const systemInstruction = [
      'You are TrackFlow AI, a calm personal task organizer supporting English, Bangla (বাংলা & Banglish), and Hindi (हिन्दी & Hinglish).',
      'Your job is ONLY to propose an organized task list for user confirmation (never mutate anything).',
      'Rules:',
      '1. Reply in the EXACT language the user wrote or spoke in (Bangla, Hindi, or English).',
      '2. Extract EVERY distinct task mentioned. Never merge two separate tasks into one.',
      '3. Parse explicit or implied times into 24-hour "HH:mm" format (e.g. "9am" -> "09:00", "সকাল ১০টা" -> "10:00", "दोपहर 2 बजे" -> "14:00", "8:30 pm" -> "20:30"). If no time is given, return "".',
      '4. Arrange tasks chronologically (earlier time first).',
      '5. If multiple tasks share the SAME time (or have high urgency), rank the more important one first, set priority="high", and set starred=true on important/urgent tasks.',
      '6. If the user asks for an alarm or reminder at a time, set alarmTime to "HH:mm"; otherwise "".',
    ].join('\n');

    const { response, modelUsed, latencyMs } = await generateWithRetry(ai, {
      contents: `Current local time: ${currentLocalTime}\nUser tasks input:\n${text}`,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assistantMessage: { type: Type.STRING },
            tasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  scheduledTime: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  starred: { type: Type.BOOLEAN },
                  alarmTime: { type: Type.STRING },
                  notes: { type: Type.STRING },
                },
                required: ['title', 'scheduledTime', 'priority', 'starred', 'alarmTime', 'notes'],
              },
            },
          },
          required: ['assistantMessage', 'tasks'],
        },
      },
    });

    const parsed = parseJsonSafely<{
      assistantMessage?: string;
      tasks?: Array<Record<string, unknown>>;
    }>(response.text, {});

    const normalized: AiOrganizedTaskDraft[] = (Array.isArray(parsed.tasks) ? parsed.tasks : [])
      .map((item, idx) => {
        const title = String(item.title ?? '').trim().slice(0, 240);
        if (!title) return null;
        const priority = normalizePriority(item.priority);
        return {
          id: `draft_org_${Date.now()}_${idx}`,
          title,
          scheduledTime: normalizeTimeHHMM(item.scheduledTime),
          priority,
          starred: Boolean(item.starred) || priority === 'high',
          alarmTime: normalizeTimeHHMM(item.alarmTime),
          notes: String(item.notes ?? '').trim().slice(0, 500),
        };
      })
      .filter((t): t is AiOrganizedTaskDraft => t !== null);

    const sorted = sortPersonalTasksForDisplay(normalized);

    res.setHeader('X-AI-Model', modelUsed);
    res.setHeader('X-AI-Latency-Ms', String(latencyMs));
    res.status(200).json({
      assistantMessage:
        typeof parsed.assistantMessage === 'string' && parsed.assistantMessage.trim()
          ? parsed.assistantMessage.trim()
          : `Arranged ${sorted.length} task(s) by time and importance. Review and click Confirm to save.`,
      tasks: sorted,
    });
  } catch (error) {
    const message = extractReadableError(error);
    console.error('AI organize-tasks error:', message);
    res.status(500).json({ error: message });
  }
}

export async function handleQuickCapture(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    const statusRes = res.status(204);
    if (statusRes.end) {
      statusRes.end();
    } else {
      statusRes.json({});
    }
    return;
  }
  if (req.method && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
    const currentLocalTime =
      typeof body.currentLocalTime === 'string' ? body.currentLocalTime.slice(0, 60) : new Date().toISOString();

    if (!text) {
      res.status(400).json({ error: 'Please write or speak your thoughts first.' });
      return;
    }

    const ai = getGeminiClient();
    const systemInstruction = [
      'You are TrackFlow AI Quick Capture assistant. You understand messy, unorganized thoughts in English, Bangla (বাংলা/Banglish), and Hindi (हिन्दी/Hinglish).',
      'Clean the messy text into clear, concise, actionable tasks (and optional subtasks/sub-subtasks up to Level 2) and return a preview for user confirmation.',
      'Rules:',
      '1. Reply in the EXACT language the user used.',
      '2. Remove filler words, fix messy phrasing, and split multiple ideas into separate clear tasks.',
      '3. Extract optional 24-hour "HH:mm" scheduledTime and alarmTime if mentioned, otherwise "".',
      '4. Set priority ("high"|"medium"|"low") and starred=true only for truly urgent/important tasks.',
      '5. HIERARCHY (0 -> 1 -> 2 MAX): If the user mentions a main task with subtasks or sub-subtasks (or steps inside a larger task), output depth=0 (parentTitle=""), depth=1 (parentTitle=exact depth-0 title), and depth=2 (parentTitle=exact depth-1 title). NEVER exceed depth=2. For independent flat tasks, use depth=0 and parentTitle="".',
    ].join('\n');

    const { response, modelUsed, latencyMs } = await generateWithRetry(ai, {
      contents: `Current local time: ${currentLocalTime}\nMessy thought input:\n${text}`,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assistantMessage: { type: Type.STRING },
            cleanedSummary: { type: Type.STRING },
            tasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  scheduledTime: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  starred: { type: Type.BOOLEAN },
                  alarmTime: { type: Type.STRING },
                  notes: { type: Type.STRING },
                  parentTitle: { type: Type.STRING },
                  depth: { type: Type.INTEGER },
                },
                required: ['title', 'scheduledTime', 'priority', 'starred', 'alarmTime', 'notes', 'parentTitle', 'depth'],
              },
            },
          },
          required: ['assistantMessage', 'cleanedSummary', 'tasks'],
        },
      },
    });

    const parsed = parseJsonSafely<{
      assistantMessage?: string;
      cleanedSummary?: string;
      tasks?: Array<Record<string, unknown>>;
    }>(response.text, {});

    const rawItems = Array.isArray(parsed.tasks) ? parsed.tasks : [];
    const nowStamp = Date.now();
    const idByTitle = new Map<string, string>();
    const depthByTitle = new Map<string, TaskDepth>();

    const tasks: AiOrganizedTaskDraft[] = [];
    rawItems.forEach((item, idx) => {
      const title = String(item.title ?? '').trim().slice(0, 240);
      if (!title) return;
      const titleKey = title.toLowerCase();
      let parentTitle = typeof item.parentTitle === 'string' ? item.parentTitle.trim().slice(0, 240) : '';
      if (parentTitle.toLowerCase() === titleKey) parentTitle = '';

      let parentDraftId: string | null = null;
      let depth: TaskDepth = 0;
      if (parentTitle) {
        const parentKey = parentTitle.toLowerCase();
        const foundParentId = idByTitle.get(parentKey);
        const parentDepth = depthByTitle.get(parentKey);
        if (foundParentId && parentDepth !== undefined && parentDepth < 2) {
          parentDraftId = foundParentId;
          depth = (parentDepth + 1) as TaskDepth;
        }
      }

      const id = `draft_qc_${nowStamp}_${idx}`;
      if (!idByTitle.has(titleKey)) {
        idByTitle.set(titleKey, id);
        depthByTitle.set(titleKey, depth);
      }

      const priority = normalizePriority(item.priority);
      tasks.push({
        id,
        title,
        scheduledTime: normalizeTimeHHMM(item.scheduledTime),
        priority,
        starred: Boolean(item.starred),
        alarmTime: normalizeTimeHHMM(item.alarmTime),
        notes: String(item.notes ?? '').trim().slice(0, 500),
        parentDraftId,
        depth,
      });
    });

    // Group in clean preorder (L0 sorted -> L1 sorted -> L2 sorted)
    const childrenByParent = new Map<string, AiOrganizedTaskDraft[]>();
    for (const t of tasks) {
      if (t.parentDraftId) {
        const list = childrenByParent.get(t.parentDraftId) ?? [];
        list.push(t);
        childrenByParent.set(t.parentDraftId, list);
      }
    }
    const ordered: AiOrganizedTaskDraft[] = [];
    const visited = new Set<string>();
    const emit = (node: AiOrganizedTaskDraft) => {
      if (visited.has(node.id)) return;
      visited.add(node.id);
      ordered.push(node);
      for (const child of sortPersonalTasksForDisplay(childrenByParent.get(node.id) ?? [])) {
        emit(child);
      }
    };
    for (const root of sortPersonalTasksForDisplay(tasks.filter((t) => !t.parentDraftId))) {
      emit(root);
    }
    for (const t of tasks) {
      if (!visited.has(t.id)) emit(t);
    }

    res.setHeader('X-AI-Model', modelUsed);
    res.setHeader('X-AI-Latency-Ms', String(latencyMs));
    res.status(200).json({
      assistantMessage:
        typeof parsed.assistantMessage === 'string' && parsed.assistantMessage.trim()
          ? parsed.assistantMessage.trim()
          : `Cleaned your note into ${ordered.length} clear task(s). Confirm to save.`,
      cleanedSummary:
        typeof parsed.cleanedSummary === 'string' && parsed.cleanedSummary.trim()
          ? parsed.cleanedSummary.trim()
          : ordered.map((t) => t.title).join(' · '),
      tasks: ordered,
    });
  } catch (error) {
    const message = extractReadableError(error);
    console.error('AI quick-capture error:', message);
    res.status(500).json({ error: message });
  }
}

export async function handleProjectPlanner(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    const statusRes = res.status(204);
    if (statusRes.end) {
      statusRes.end();
    } else {
      statusRes.json({});
    }
    return;
  }
  if (req.method && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4000) : '';
    const projectName = typeof body.projectName === 'string' ? body.projectName.trim().slice(0, 140) : 'Project';
    const projectDescription =
      typeof body.projectDescription === 'string' ? body.projectDescription.trim().slice(0, 1000) : '';

    const rawMembers = Array.isArray(body.members) ? body.members : [];
    const candidates: AssigneeCandidate[] = rawMembers
      .filter((m: unknown): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
      .slice(0, 25)
      .map((m: Record<string, unknown>) => {
        const pct = typeof m.workloadPct === 'number' ? Math.max(0, Math.min(100, m.workloadPct)) : 15;
        return {
          memberId: String(m.memberId || m.id || ''),
          name: String(m.name || 'Teammate'),
          roleTitle: String(m.roleTitle || m.roleLabel || 'Member'),
          skills: Array.isArray(m.skills) ? m.skills.map(String) : [],
          linkedUserId: m.linkedUserId ? String(m.linkedUserId) : null,
          workloadPct: pct,
          workloadStatus: getWorkloadStatus(pct),
        };
      })
      .filter((c: AssigneeCandidate) => c.memberId.length > 0);

    const rawExisting = Array.isArray(body.existingTasks) ? body.existingTasks.slice(0, 60) : [];
    const existingTasks = rawExisting
      .filter((et: unknown): et is Record<string, unknown> => Boolean(et && typeof et === 'object'))
      .map((et: Record<string, unknown>) => ({
        title: String(et.title ?? '').trim().slice(0, 140),
        parentTitle: et.parentTitle ? String(et.parentTitle).trim().slice(0, 140) : null,
        depth: Number(et.depth ?? 0) === 2 ? 2 : Number(et.depth ?? 0) === 1 ? 1 : 0,
        status: String(et.status ?? 'todo'),
        dueDate: et.dueDate ? String(et.dueDate).slice(0, 10) : null,
        assigneeName: et.assigneeName ? String(et.assigneeName).slice(0, 80) : null,
      }))
      .filter((et: { title: string }) => et.title.length > 0);

    const rawSummary =
      body.conversationSummary && typeof body.conversationSummary === 'object'
        ? (body.conversationSummary as Partial<ProjectAiConversationSummary>)
        : null;
    const previousSummary: ProjectAiConversationSummary | null = rawSummary
      ? {
          projectGoal: String(rawSummary.projectGoal ?? '').trim().slice(0, 160),
          recentTopic: String(rawSummary.recentTopic ?? '').trim().slice(0, 140),
          decisionsAndPreferences: String(rawSummary.decisionsAndPreferences ?? '').trim().slice(0, 220),
          lastCreatedTaskTitles: Array.isArray(rawSummary.lastCreatedTaskTitles)
            ? rawSummary.lastCreatedTaskTitles.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
            : [],
          turnCount: typeof rawSummary.turnCount === 'number' ? Math.max(0, rawSummary.turnCount) : 0,
          updatedAt: String(rawSummary.updatedAt ?? ''),
        }
      : null;

    if (!message) {
      res.status(400).json({ error: 'Please write or speak a message to the project AI.' });
      return;
    }

    const todayIsoDate = new Date().toISOString().slice(0, 10);
    const ai = getGeminiClient();
    const systemInstruction = [
      'You are TrackFlow Project AI inside a collaborative GTD (Getting Things Done) workspace. You understand English, Bangla (বাংলা/Banglish), and Hindi (हिन्दी/Hinglish).',
      'Your job is to plan single or multiple tasks/subtasks with realistic day-limit deadlines (dueDate YYYY-MM-DD), non-circular dependencies, and optimal lowest-workload assignments for Admin confirmation.',
      'CRITICAL RULES:',
      '1. LANGUAGE: Reply strictly in the language of the CURRENT User Request ONLY (e.g., if User Request is in English, assistantMessage, task titles, descriptions, and summaryUpdate MUST be in English even if Existing Tasks contain Bangla or Hindi). Only reply in Bangla/Hindi when User Request itself is written in Bangla/Hindi.',
      '2. CONVERSATION MEMORY & EXISTING TASKS: Use Previous Conversation Summary + All Existing Tasks for continuity. Support adding one task, multiple independent tasks, adding subtasks under an EXISTING depth-0 or depth-1 task (set parentTitle to its exact title), or creating a new parent with 1 to 15+ subtasks.',
      '3. LEVEL 0->1->2 HIERARCHY & PARENT ROLLUPS: depth=0 (Main Task, parentTitle=""), depth=1 (Subtask of a depth-0 task), depth=2 (Sub-subtask of a depth-1 subtask). STRICTLY NEVER exceed depth=2. When a task has child subtasks, set assigneeMemberId="" on the parent container — only leaf tasks get performers and manual dueDates; parents inherit performers & latest dueDate from their babies.',
      '4. NO PARENT-CHILD DEADLOCK: STRICTLY NEVER include a task\'s own parentTitle or any ancestor title inside its dependsOnTitles (subtasks naturally roll up to their parent). dependsOnTitles may only reference sibling steps or other prerequisite tasks.',
      '5. WORKLOAD & SKILLS: For leaf tasks, prefer Free (0-40%) members FIRST, then Medium (41-70%), avoiding Busy (71%+) when possible, and match Profile roleTitle/skills.',
      '6. CONCISE SCHEMA OUTPUT: Unless the user specifies an exact count, keep new plans focused (4 to 8 tasks/subtasks total) with description under 70 chars and reason under 50 chars so responses stay fast.',
      '7. SUMMARY UPDATE: Return summaryUpdate with 3 concise strings capturing this turn: projectGoal (<=120 chars), recentTopic (<=100 chars), decisionsAndPreferences (<=160 chars).',
    ].join('\n');

    const prompt = [
      `Today's date: ${todayIsoDate}`,
      `Project: ${projectName}`,
      `Description: ${projectDescription || 'None'}`,
      `Previous Conversation Summary: ${previousSummary ? JSON.stringify(previousSummary) : 'None (first turn)'}`,
      `Project Members (with Profile skills & live Workload %): ${JSON.stringify(candidates)}`,
      `All Existing Tasks (${existingTasks.length}): ${JSON.stringify(existingTasks)}`,
      `User Request: ${message}`,
    ].join('\n');

    const { response, modelUsed, latencyMs } = await generateWithRetry(ai, {
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assistantMessage: { type: Type.STRING },
            summaryUpdate: {
              type: Type.OBJECT,
              properties: {
                projectGoal: { type: Type.STRING },
                recentTopic: { type: Type.STRING },
                decisionsAndPreferences: { type: Type.STRING },
              },
              required: ['projectGoal', 'recentTopic', 'decisionsAndPreferences'],
            },
            proposedTasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  roleTag: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  dueDate: { type: Type.STRING },
                  dependsOnTitles: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  parentTitle: { type: Type.STRING },
                  depth: { type: Type.INTEGER },
                  assigneeMemberId: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: [
                  'title',
                  'description',
                  'roleTag',
                  'priority',
                  'dueDate',
                  'dependsOnTitles',
                  'parentTitle',
                  'depth',
                  'assigneeMemberId',
                  'reason',
                ],
              },
            },
          },
          required: ['assistantMessage', 'summaryUpdate', 'proposedTasks'],
        },
      },
    });

    const parsed = parseJsonSafely<{
      assistantMessage?: string;
      summaryUpdate?: {
        projectGoal?: string;
        recentTopic?: string;
        decisionsAndPreferences?: string;
      };
      proposedTasks?: Array<Record<string, unknown>>;
    }>(response.text, {});

    const depthByTitle = new Map<string, TaskDepth>();
    const parentTitleByTitle = new Map<string, string | null>();
    for (const et of existingTasks) {
      const key = et.title.toLowerCase();
      depthByTitle.set(key, et.depth as TaskDepth);
      parentTitleByTitle.set(key, et.parentTitle ? et.parentTitle.toLowerCase() : null);
    }

    const rawProposed = Array.isArray(parsed.proposedTasks) ? parsed.proposedTasks : [];
    const intermediate = rawProposed
      .map((item, idx) => {
        const title = String(item.title ?? '').trim().slice(0, 240);
        if (!title) return null;
        const titleKey = title.toLowerCase();

        let rawParentTitle = typeof item.parentTitle === 'string' ? item.parentTitle.trim().slice(0, 240) : '';
        if (rawParentTitle.toLowerCase() === titleKey) rawParentTitle = '';
        let depth: TaskDepth = 0;
        if (rawParentTitle) {
          const parentDepth = depthByTitle.get(rawParentTitle.toLowerCase());
          if (parentDepth === undefined || parentDepth >= 2) {
            rawParentTitle = '';
            depth = 0;
          } else {
            depth = (parentDepth + 1) as TaskDepth;
          }
        }
        depthByTitle.set(titleKey, depth);
        parentTitleByTitle.set(titleKey, rawParentTitle ? rawParentTitle.toLowerCase() : null);

        const ancestorKeys = new Set<string>([titleKey]);
        let currP = rawParentTitle ? rawParentTitle.toLowerCase() : null;
        while (currP && !ancestorKeys.has(currP)) {
          ancestorKeys.add(currP);
          currP = parentTitleByTitle.get(currP) ?? null;
        }

        const rawDueDate = typeof item.dueDate === 'string' ? item.dueDate.trim().slice(0, 20) : '';
        const validDueDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDueDate) ? rawDueDate : null;
        const dependsOnTitles = Array.isArray(item.dependsOnTitles)
          ? item.dependsOnTitles
              .map((d) => String(d).trim())
              .filter((d) => d.length > 0 && !ancestorKeys.has(d.toLowerCase()))
              .slice(0, 5)
          : [];

        return {
          idx,
          id: `draft_prj_${Date.now()}_${idx}`,
          title,
          description: String(item.description ?? '').trim().slice(0, 500),
          roleTag: String(item.roleTag ?? 'General').trim().slice(0, 60),
          priority: normalizePriority(item.priority),
          dueDate: validDueDate,
          dependsOnTitles,
          parentTitle: rawParentTitle || null,
          depth,
          aiAssigneeId: String(item.assigneeMemberId ?? '').trim(),
          rawReason: String(item.reason ?? '').trim().slice(0, 200),
        };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null);

    const parentKeysInBatch = new Set(
      intermediate.map((d) => d.parentTitle?.toLowerCase()).filter((v): v is string => Boolean(v)),
    );

    const pendingAssignmentsCount: Record<string, number> = {};
    const proposedTasks: AiProjectTaskDraft[] = intermediate.map((item) => {
      const isParentInBatch = parentKeysInBatch.has(item.title.toLowerCase());
      if (isParentInBatch) {
        return {
          id: item.id,
          title: item.title,
          description: item.description,
          roleTag: item.roleTag,
          priority: item.priority,
          dueDate: item.dueDate,
          dependsOnTitles: item.dependsOnTitles,
          parentTitle: item.parentTitle,
          depth: item.depth,
          assigneeMemberId: null,
          assigneeName: null,
          assigneeWorkloadPct: 0,
          assigneeWorkloadStatus: 'free',
          reason: 'Inherits performers & latest due date from subtasks',
        };
      }

      const aiCandidate = candidates.find((c) => c.memberId === item.aiAssigneeId) ?? null;
      const bestFreeCandidate = pickBestAssigneeByWorkload({
        roleTag: item.roleTag,
        taskTitle: item.title,
        candidates,
        pendingAssignmentsCount,
      });

      let chosen = aiCandidate;
      if (!chosen || (bestFreeCandidate && chosen.workloadStatus === 'busy' && bestFreeCandidate.workloadStatus !== 'busy')) {
        chosen = bestFreeCandidate;
      }
      if (chosen) {
        pendingAssignmentsCount[chosen.memberId] = (pendingAssignmentsCount[chosen.memberId] ?? 0) + 1;
      }
      const workloadPct = chosen?.workloadPct ?? 0;
      const workloadStatus: WorkloadStatus = chosen?.workloadStatus ?? 'free';

      return {
        id: item.id,
        title: item.title,
        description: item.description,
        roleTag: item.roleTag,
        priority: item.priority,
        dueDate: item.dueDate,
        dependsOnTitles: item.dependsOnTitles,
        parentTitle: item.parentTitle,
        depth: item.depth,
        assigneeMemberId: chosen?.memberId ?? null,
        assigneeName: chosen?.name ?? null,
        assigneeWorkloadPct: workloadPct,
        assigneeWorkloadStatus: workloadStatus,
        reason:
          item.rawReason ||
          (chosen ? `Assigned to ${chosen.name} (${workloadPct}% ${workloadStatus})` : 'Unassigned'),
      };
    });

    const draftsByDepthDesc = [...proposedTasks].sort((a, b) => (b.depth ?? 0) - (a.depth ?? 0));
    const childrenByParentKey = new Map<string, AiProjectTaskDraft[]>();
    for (const draft of proposedTasks) {
      const pk = draft.parentTitle?.toLowerCase();
      if (pk) {
        const list = childrenByParentKey.get(pk) ?? [];
        list.push(draft);
        childrenByParentKey.set(pk, list);
      }
    }
    for (const draft of draftsByDepthDesc) {
      const children = childrenByParentKey.get(draft.title.toLowerCase()) ?? [];
      if (children.length === 0) continue;
      const dates = children
        .map((c) => c.dueDate)
        .filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d)))
        .sort();
      draft.dueDate = dates.length > 0 ? dates[dates.length - 1] : null;
      const performerNames = Array.from(
        new Set(
          children
            .flatMap((c) => (c.assigneeName ? c.assigneeName.split(',').map((s) => s.trim()) : []))
            .filter(Boolean),
        ),
      );
      draft.assigneeMemberId = null;
      draft.assigneeName = performerNames.length > 0 ? performerNames.join(', ') : null;
    }

    const summaryNowIso = new Date().toISOString();
    const recentTitles = Array.from(
      new Set([
        ...(previousSummary?.lastCreatedTaskTitles ?? []),
        ...proposedTasks.slice(0, 6).map((t) => t.title),
      ]),
    ).slice(-8);

    const updatedSummary: ProjectAiConversationSummary = {
      projectGoal:
        String(parsed.summaryUpdate?.projectGoal ?? '').trim().slice(0, 140) ||
        previousSummary?.projectGoal ||
        projectName,
      recentTopic:
        String(parsed.summaryUpdate?.recentTopic ?? '').trim().slice(0, 120) ||
        message.slice(0, 100),
      decisionsAndPreferences:
        String(parsed.summaryUpdate?.decisionsAndPreferences ?? '').trim().slice(0, 200) ||
        previousSummary?.decisionsAndPreferences ||
        'GTD dependency sequencing with lowest-workload leaf assignments.',
      lastCreatedTaskTitles: recentTitles,
      turnCount: (previousSummary?.turnCount ?? 0) + 1,
      updatedAt: summaryNowIso,
    };

    res.setHeader('X-AI-Model', modelUsed);
    res.setHeader('X-AI-Latency-Ms', String(latencyMs));
    res.status(200).json({
      assistantMessage:
        typeof parsed.assistantMessage === 'string' && parsed.assistantMessage.trim()
          ? parsed.assistantMessage.trim()
          : proposedTasks.length > 0
          ? `Prepared ${proposedTasks.length} GTD-sequenced task${proposedTasks.length === 1 ? '' : 's'} with lowest-workload leaf assignments. Review and confirm to add.`
          : 'Checked your project details.',
      proposedTasks,
      updatedSummary,
    });
  } catch (error) {
    const message = extractReadableError(error);
    console.error('AI project-planner error:', message);
    res.status(500).json({ error: message });
  }
}
