# REQUIREMENTS ANALYSIS DOCUMENT

| Field | Details |
| :--- | :--- |
| **Project** | TrackFlow |
| **Course** | CSE309 |
| **Instructor** | MD Abu Sayed |
| **Institution** | Independent University, Bangladesh (IUB) |
| **Section** | 04 |
| **Group Member 1** | Nasar Ahmed Saimoon Patwary (ID: 2311991) |
| **Group Member 2** | [Group Member Name] (ID: [Group Member ID]) |

---

## 1. INTRODUCTION TO REQUIREMENTS ANALYSIS

This document details the requirement analysis, refinement, conflict resolution, SMART validation, and MoSCoW prioritization for the **TrackFlow** platform using pre-survey and post-survey insights, system feature tables, and scope boundaries.

### Prefix Legend
- **FR** → Functional Requirements
- **CT** → Custom Task Management | **QC** → Quick Capture AI | **AL** → Alarms
- **PA** → Project AI Planner | **HI** → Hierarchy & GTD | **NW** → Network, Workload & Chat
- **NFR** → Non-Functional Requirements

---

## 2. FEATURE ALLOCATION & INPUT–PROCESSING–OUTPUT ANALYSIS

| Group Member | Features | Stakeholders / Users | Input | Processing / Value Addition | Output |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [Group Member Name] | Custom Task Management | Individual Users (Students, Professionals) | Task title, priority (`High`/`Medium`/`Low`), optional time, star mark, Active/All filter. | Validates inputs, sorts tasks by status, time, star, and priority, and saves updates. **Value Addition:** Replaces scattered notes with a structured list, saving daily organizing time. | Clean, sorted Dashboard task list with quick completion toggles, star priority, and status filters. |
| [Group Member Name] | AI Smart Schedule & Priority Assistant | Individual Users (Busy & Multilingual Planners) | Messy text or voice notes (English, Bangla, or Hindi) and current local time. | Gemini AI removes filler words, splits thoughts into tasks, extracts 24-hour times, and ranks priorities. **Value Addition:** Turns raw thoughts into a sorted schedule in seconds, saving manual planning time. | Editable preview of cleaned tasks, summary, and suggested subtasks saved on confirmation. |
| [Group Member Name] | Automated Task Alarm & Reminder Watcher | Individual Users with Time-Sensitive Tasks | Scheduled `HH:mm` alarm time set manually or by AI on active personal tasks. | Checks local time every 10s against untriggered alarms, rings chime, and marks fired. **Value Addition:** Removes separate phone alarm setup and prevents missed deadlines. | Audible 3-note chime and on-screen toast reminder showing the due task and time. |
| Nasar Ahmed Saimoon Patwary | Project AI GTD Planner & Workload-Aware Team Assignment | Project Admins, Team Members | Project prompt (text/voice), project info, member skills, live workload %, existing tasks, chat memory. | AI builds GTD task tree with deadlines and non-circular dependencies, assigning leaf tasks to `Free`/lowest-workload matched members. **Value Addition:** Replaces hours of manual planning and workload guessing with fair delegation. | Proposed task hierarchy with assignees, workload %, deadlines, and reasoning, saved after Admin approval. |
| Nasar Ahmed Saimoon Patwary | 3-Level Task Hierarchy, GTD Sequencing & Automated Parent Rollups | Project Admins, Team Members, Individual Users | Tasks, subtasks, and sub-subtasks (`Level 0–2`), prerequisites, leaf dates/performers, completion actions. | Locks blocked/parent tasks, highlights member Next Action, and auto-rolls up progress %, status, performers, and latest due dates. **Value Addition:** Eliminates manual progress math and deadline recalculations. | Indented task cards with progress bars, Next Action highlights, inherited parent details, and submit-accept workflow. |
| Nasar Ahmed Saimoon Patwary | Live Workload Balancing, Peer Networking & Collaboration Messaging | Project Admins, Team Members, Connected Peers | Profile role/skills, active leaf counts, email/name search, invites, chat messages. | Computes live workload (`15%` per active leaf task into `Free`/`Medium`/`Busy`), verifies requests, and syncs chats. **Value Addition:** Prevents overloading busy teammates and combines capacity checking with chat in one app. | Live workload bars, teammate directory, mutual Network list, project teams, and real-time 1-on-1 & project chats. |

---

## 3. SMART VALIDATION

| Section | Compact Details & Specifications |
| :--- | :--- |
| **S** (Specific) | Personal task CRUD + multilingual Quick Capture AI (`FR-CT-01..04`, `FR-QC-01..05`), automated 10s alarm watcher (`FR-AL-01..03`), and collaborative GTD project hierarchy with lowest-workload AI assignment (`FR-PA-01..05`, `FR-HI-01..06`). |
| **M** (Measurable) | Workload computed strictly as `min(100, activeLeafTasks * 15)%` (`Free 0–40%`, `Medium 41–70%`, `Busy 71%+`); completion percentages truncated cleanly (`0–100%`); 100% unit-tested pure GTD, hierarchy, workload, and RBAC utilities (`node:test`). |
| **A** (Achievable) | Built on a single React + TypeScript + Vite SPA, Express `/api/ai/*` endpoints using `@google/genai`, and Firebase Auth + Firestore within a single semester scope (`NFR-01` to `NFR-04`). |
| **R** (Relevant) | Directly addresses student & small-team pain points confirmed by pre-survey data (scattered chat/notes 75%, hidden teammate workload 60%, slow manual structuring 55%). |
| **T** (Time-Bound) | Designed for immediate browser use with zero onboarding manual (`NFR-02`) and single-semester delivery milestones. |

---

## 4. MoSCoW PRIORITIZATION

| Priority | Features & Requirement IDs |
| :--- | :--- |
| **(M) Must Have** | Manual task management (`FR-CT-01..04`), AI Quick Capture with editable preview (`FR-QC-01..05`), 3-level hierarchy `0 → 1 → 2` & automated parent rollups (`FR-HI-01..06`), Project AI GTD Planner with Admin confirmation (`FR-PA-01..05`), Live Workload Balancing (`FR-NW-01..03`), Core NFRs (`NFR-01` to `NFR-04`). |
| **(S) Should Have** | Multilingual voice dictation EN/BN/HI (`FR-QC-02`), Automated 10s Task Alarm & chime (`FR-AL-01..03`), Peer Networking via SHA-256 email/directory + 1-on-1 & Project Chat (`FR-NW-04..06`), Admin `"I accepted it"` review badge. |
| **(C) Could Have** | Demo Workspace mode with pre-seeded collaborative project for instant tryout without Google login; Dark Mode theme toggle; 5-parameter rolling AI conversation memory. |
| **(W) Won't Have (Out of Scope)** | Unconfirmed AI auto-deletion/mutation of saved tasks, unlimited 4+ subtask nesting levels, paid enterprise HR/payroll/billing modules, mandatory native mobile/desktop app downloads. |

---

## 5. CONFLICT RESOLUTION & RISK LOG

| Risk / Conflict | Impact | Resolution Implemented in TrackFlow |
| :--- | :--- | :--- |
| **AI Hallucinating Deep Nesting or Deadlocks** | Users get stuck in circular task dependencies or messy 5-level trees. | Enforced `MAX_TASK_DEPTH = 2` in both AI parsers and UI (`gtd.ts`, `personalHierarchy.ts`) and stripped ancestor titles from `dependsOnTitles`. |
| **Parent Tasks Double-Counting Workload** | Teammates look overloaded (`Busy`) when holding container tasks. | `workload.ts` strictly excludes any task that has child subtasks (`!parentTaskIds.has(t.id)`), counting only actionable leaf tasks. |
| **Group Member Editing Unapproved Work** | Premature completion marks parent projects done without Admin review. | Enforced RBAC (`projectPermissions.ts`): members click `"I did that"` (`submitted`), while only the Project Admin marks `"I accepted it"` (`done`). |
| **API Key Exposure in Browser Bundle** | Exposing `GEMINI_API_KEY` publicly on client builds. | All Gemini SDK calls run server-side inside `api/_lib/aiHandlers.ts` (`/api/ai/*`); client bundle never reads secret keys. |
