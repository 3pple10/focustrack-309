import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  TaskDepth,
  TaskPriority,
  WorkloadStatus,
} from './src/types/trackflow.ts';
import {
  getWorkloadStatus,
  pickBestAssigneeByWorkload,
  sortPersonalTasksForDisplay,
  type AssigneeCandidate,
} from './src/utils/workload.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

function getFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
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
  return JSON.parse(cleaned) as T;
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Omit<GenerateContentParameters, 'model'>,
): Promise<{ response: GenerateContentResponse; modelUsed: string; latencyMs: number }> {
  const startedAt = Date.now();
  const attempts: Array<{ model: string; thinkingLevel: ThinkingLevel; timeoutMs: number }> = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 25000 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 25000 },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinkingLevel, timeoutMs } = attempts[i];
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
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Model ${model} timed out after ${timeoutMs}ms`)), timeoutMs),
        ),
      ]);
      return { response, modelUsed: model, latencyMs: Date.now() - startedAt };
    } catch (err) {
      lastError = err;
      const msg = extractReadableError(err).toLowerCase();
      const isAuthOrConfigFatal =
        msg.includes('api_key') ||
        msg.includes('api key') ||
        msg.includes('401') ||
        msg.includes('403') ||
        msg.includes('permission_denied');
      if (isAuthOrConfigFatal || i === attempts.length - 1) {
        throw err;
      }
    }
  }
  throw lastError ?? new Error('Gemini AI request failed.');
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

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'trackflow',
      env: process.env.NODE_ENV || 'development',
      firebaseProjectId: FIREBASE_PROJECT_ID,
    });
  });

  // Feature 1: Smart Task Organizer (Bangla, English, Hindi + Voice transcripts)
  app.post('/api/ai/organize-tasks', async (req, res) => {
    try {
      const body = req.body ?? {};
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

      // Deterministic server sort: earlier time first -> starred -> high priority
      const sorted = sortPersonalTasksForDisplay(normalized);

      res.setHeader('X-AI-Model', modelUsed);
      res.setHeader('X-AI-Latency-Ms', String(latencyMs));
      res.json({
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
  });

  // Feature 2: Quick Capture Cleanup (Bangla, English, Hindi messy thought -> clear tasks)
  app.post('/api/ai/quick-capture', async (req, res) => {
    try {
      const body = req.body ?? {};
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
        'Clean the messy text into clear, concise, actionable tasks and return a preview for user confirmation.',
        'Rules:',
        '1. Reply in the EXACT language the user used.',
        '2. Remove filler words, fix messy phrasing, and split multiple ideas into separate clear tasks.',
        '3. Extract optional 24-hour "HH:mm" scheduledTime and alarmTime if mentioned, otherwise "".',
        '4. Set priority ("high"|"medium"|"low") and starred=true only for truly urgent/important tasks.',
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
                  },
                  required: ['title', 'scheduledTime', 'priority', 'starred', 'alarmTime', 'notes'],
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

      const tasks: AiOrganizedTaskDraft[] = (Array.isArray(parsed.tasks) ? parsed.tasks : [])
        .map((item, idx) => {
          const title = String(item.title ?? '').trim().slice(0, 240);
          if (!title) return null;
          const priority = normalizePriority(item.priority);
          return {
            id: `draft_qc_${Date.now()}_${idx}`,
            title,
            scheduledTime: normalizeTimeHHMM(item.scheduledTime),
            priority,
            starred: Boolean(item.starred),
            alarmTime: normalizeTimeHHMM(item.alarmTime),
            notes: String(item.notes ?? '').trim().slice(0, 500),
          };
        })
        .filter((t): t is AiOrganizedTaskDraft => t !== null);

      const sorted = sortPersonalTasksForDisplay(tasks);

      res.setHeader('X-AI-Model', modelUsed);
      res.setHeader('X-AI-Latency-Ms', String(latencyMs));
      res.json({
        assistantMessage:
          typeof parsed.assistantMessage === 'string' && parsed.assistantMessage.trim()
            ? parsed.assistantMessage.trim()
            : `Cleaned your note into ${sorted.length} clear task(s). Confirm to save.`,
        cleanedSummary:
          typeof parsed.cleanedSummary === 'string' && parsed.cleanedSummary.trim()
            ? parsed.cleanedSummary.trim()
            : sorted.map((t) => t.title).join(' · '),
        tasks: sorted,
      });
    } catch (error) {
      const message = extractReadableError(error);
      console.error('AI quick-capture error:', message);
      res.status(500).json({ error: message });
    }
  });

  // Feature 3: Collaborative Project AI Chatbot (Bangla, English, Hindi + Lowest-Workload Auto-Assign)
  app.post('/api/ai/project-planner', async (req, res) => {
    try {
      const body = req.body ?? {};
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

      const existingTasks = Array.isArray(body.existingTasks) ? body.existingTasks.slice(0, 30) : [];

      if (!message) {
        res.status(400).json({ error: 'Please write or speak a message to the project AI.' });
        return;
      }

      const todayIsoDate = new Date().toISOString().slice(0, 10);
      const ai = getGeminiClient();
      const systemInstruction = [
        'You are TrackFlow Project AI inside a collaborative GTD (Getting Things Done) workspace. You understand Bangla (বাংলা/Banglish), English, and Hindi (हिन्दी/Hinglish).',
        'Your job is to break down project goals into clear, sequenced GTD tasks with dependencies, realistic day-limit deadlines (dueDate YYYY-MM-DD), and the BEST team member assigned for Admin confirmation.',
        'CRITICAL GTD & ASSIGNMENT RULES:',
        '1. Prefer people whose Workload is LOWER: Free (0-40%) FIRST, then Medium (41-70%), and avoid Busy (71%+) whenever Free or Medium members exist.',
        '2. Match the requested role and member Profile skills (roleTitle + skills) among lower-workload people.',
        '3. Sequence work using GTD logic: put foundational/no-dependency tasks first with earlier dueDate (starting from today), and put dependent follow-up tasks later with dependsOnTitles referencing the exact prerequisite task title(s) from this plan or existingTasks.',
        '4. Set dueDate in "YYYY-MM-DD" format relative to today (e.g., 1 to 10 days out depending on sequence), or "" if not applicable.',
        '5. If the user asks a general question about the project without requesting new tasks, return proposedTasks=[] and answer clearly in assistantMessage.',
        '6. When breaking down structured deliverables (e.g., a Report with Title/Description/Sections), you MAY structure a 3-level hierarchy: depth=0 (Main Task, parentTitle=""), depth=1 (Subtask of a depth-0 task, parentTitle=<exact title of depth-0 parent>), and depth=2 (Sub-subtask of a depth-1 subtask, parentTitle=<exact title of depth-1 parent>). STRICTLY NEVER exceed depth=2.',
        '7. Reply in the EXACT language the user used.',
        '8. Always choose assigneeMemberId strictly from the provided Project Members list (or "" if no members exist).',
      ].join('\n');

      const prompt = [
        `Today's date: ${todayIsoDate}`,
        `Project: ${projectName}`,
        `Description: ${projectDescription || 'None'}`,
        `Project Members (with Profile skills & live Workload %): ${JSON.stringify(candidates)}`,
        `Existing Tasks: ${JSON.stringify(existingTasks)}`,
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
            required: ['assistantMessage', 'proposedTasks'],
          },
        },
      });

      const parsed = parseJsonSafely<{
        assistantMessage?: string;
        proposedTasks?: Array<Record<string, unknown>>;
      }>(response.text, {});

      const pendingAssignmentsCount: Record<string, number> = {};
      const depthByTitle = new Map<string, TaskDepth>();
      for (const et of existingTasks) {
        if (et && typeof et === 'object' && 'title' in et) {
          const t = String((et as { title?: unknown }).title ?? '').trim().toLowerCase();
          const rawD = Number((et as { depth?: unknown }).depth ?? 0);
          if (t) depthByTitle.set(t, rawD === 2 ? 2 : rawD === 1 ? 1 : 0);
        }
      }

      const rawProposed = Array.isArray(parsed.proposedTasks) ? parsed.proposedTasks : [];
      const proposedTasks: AiProjectTaskDraft[] = rawProposed
        .map((item, idx): AiProjectTaskDraft | null => {
          const title = String(item.title ?? '').trim().slice(0, 240);
          if (!title) return null;
          const roleTag = String(item.roleTag ?? 'General').trim().slice(0, 60);
          const aiAssigneeId = String(item.assigneeMemberId ?? '').trim();
          const aiCandidate = candidates.find((c) => c.memberId === aiAssigneeId) ?? null;

          // Enforce low-workload preference deterministically
          const bestFreeCandidate = pickBestAssigneeByWorkload({
            roleTag,
            taskTitle: title,
            candidates,
            pendingAssignmentsCount,
          });

          // Use AI's choice only if it's already Free/lowest tier, otherwise override with lower-workload pick
          let chosen = aiCandidate;
          if (!chosen || (bestFreeCandidate && chosen.workloadStatus === 'busy' && bestFreeCandidate.workloadStatus !== 'busy')) {
            chosen = bestFreeCandidate;
          }
          if (chosen) {
            pendingAssignmentsCount[chosen.memberId] = (pendingAssignmentsCount[chosen.memberId] ?? 0) + 1;
          }

          const workloadPct = chosen?.workloadPct ?? 0;
          const workloadStatus: WorkloadStatus = chosen?.workloadStatus ?? 'free';
          const rawDueDate = typeof item.dueDate === 'string' ? item.dueDate.trim().slice(0, 20) : '';
          const validDueDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDueDate) ? rawDueDate : null;
          const dependsOnTitles = Array.isArray(item.dependsOnTitles)
            ? item.dependsOnTitles.map((d) => String(d).trim()).filter(Boolean).slice(0, 5)
            : [];

          let rawParentTitle = typeof item.parentTitle === 'string' ? item.parentTitle.trim().slice(0, 240) : '';
          if (rawParentTitle.toLowerCase() === title.toLowerCase()) rawParentTitle = '';
          let depth: TaskDepth = 0;
          if (rawParentTitle) {
            const parentDepth = depthByTitle.get(rawParentTitle.toLowerCase());
            if (parentDepth === undefined) {
              // Parent is unknown or ordered later; promote cleanly to depth 0 if missing
              rawParentTitle = '';
              depth = 0;
            } else if (parentDepth >= 2) {
              // Strict Level 2 cap: cannot attach under a Level 2 task
              rawParentTitle = '';
              depth = 0;
            } else {
              depth = (parentDepth + 1) as TaskDepth;
            }
          }
          depthByTitle.set(title.toLowerCase(), depth);

          return {
            id: `draft_prj_${Date.now()}_${idx}`,
            title,
            description: String(item.description ?? '').trim().slice(0, 500),
            roleTag,
            priority: normalizePriority(item.priority),
            dueDate: validDueDate,
            dependsOnTitles,
            parentTitle: rawParentTitle || null,
            depth,
            assigneeMemberId: chosen?.memberId ?? null,
            assigneeName: chosen?.name ?? null,
            assigneeWorkloadPct: workloadPct,
            assigneeWorkloadStatus: workloadStatus,
            reason:
              String(item.reason ?? '').trim().slice(0, 200) ||
              (chosen ? `Assigned to ${chosen.name} (${workloadPct}% ${workloadStatus})` : 'Unassigned'),
          };
        })
        .filter((t): t is AiProjectTaskDraft => t !== null);

      res.setHeader('X-AI-Model', modelUsed);
      res.setHeader('X-AI-Latency-Ms', String(latencyMs));
      res.json({
        assistantMessage:
          typeof parsed.assistantMessage === 'string' && parsed.assistantMessage.trim()
            ? parsed.assistantMessage.trim()
            : proposedTasks.length > 0
            ? `Prepared ${proposedTasks.length} GTD-sequenced tasks matched to member skills and lower workload. Review and confirm to add.`
            : 'Checked your project details.',
        proposedTasks,
      });
    } catch (error) {
      const message = extractReadableError(error);
      console.error('AI project-planner error:', message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API route not found.' });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TrackFlow server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
