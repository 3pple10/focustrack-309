# SOFTWARE REQUIREMENTS SPECIFICATION (SRS)

| Field | Details |
| :--- | :--- |
| **Project** | TrackFlow |
| **Course** | CSE309 |
| **Instructor** | MD Abu Sayed |
| **Institution** | Independent University, Bangladesh (IUB) |
| **Section** | 04 |
| **Group Member 1** | Nasar Ahmed Saimoon Patwary (ID: 2311991) |
| **Group Member 2** | [Group Member Name] (ID: [Group Member ID]) |
| **Hosting / Stack** | Vercel / Web SPA (React, TypeScript, Tailwind CSS, Express API, Gemini AI, Firebase Auth & Cloud Firestore) |

---

## 1. INTRODUCTION

This Software Requirements Specification (SRS) defines the Functional Requirements (FR) and Non-Functional Requirements (NFR) for the **TrackFlow** web platform.

The target audience includes student developers, project evaluators, and student/professional teams seeking fast personal task organization and workload-fair group collaboration.

**TrackFlow** is a web-based personal and collaborative GTD (Getting Things Done) task workspace featuring:
1. Custom personal task management (manual creation, priority ranking, starring, status filters).
2. Multilingual AI Smart Schedule & Priority Assistant (English, Bangla, Hindi voice or messy text into structured drafts).
3. Automated real-time task alarm & reminder watcher.
4. Project AI GTD Planner & workload-aware team assignment.
5. 3-level hierarchical task engine (`Level 0 Task → Level 1 Subtask → Level 2 Sub-subtask`), GTD dependency sequencing, and automated bottom-up parent rollups.
6. Live workload balancing (`Free` / `Medium` / `Busy`), peer networking, and 1-on-1 / team messaging.

---

## 2. OVERALL DESCRIPTION

TrackFlow is engineered as a responsive web Single Page Application (SPA) backed by serverless/Node API routes (`/api/ai/*`) for Gemini AI processing and Firebase Authentication + Cloud Firestore for real-time persistence (with an offline-capable Demo mode fallback).

The primary users are university students, project team admins, and collaborative team members with basic web browser literacy. TrackFlow runs across modern browsers including **Google Chrome, Mozilla Firefox, Microsoft Edge, and Safari** (`NFR-03`).

Key project scope constraints include:
- Maximum task hierarchy depth strictly capped at **Level 2 (`Task → Subtask → Sub-subtask`)** (`FR-HI-01`).
- **Human-in-the-loop AI**: AI features propose editable drafts only and never overwrite or delete saved data without explicit user/Admin confirmation (`FR-AI-04`).
- **Exclusion** of heavy enterprise billing/payroll modules and mandatory native mobile/desktop downloads (`Won't Have`).

---

## 3. RESEARCH QUESTIONS (PROJECT MOTIVATION — SEPARATE FROM SURVEYS)

1. **RQ1 (Input Overload & Planning Delay):** How effectively can multilingual natural-language AI (text and voice in English, Bangla, and Hindi) reduce the time needed to turn messy daily thoughts into an ordered, actionable task schedule?
2. **RQ2 (Unfair Team Delegation & Hidden Overload):** How can real-time cross-project workload tracking (`Free`, `Medium`, `Busy`) paired with profile skill matching help student and collaborative teams assign tasks more fairly than manual guesswork?
3. **RQ3 (Hierarchy Confusion & Manual Progress Tracking):** To what extent does capping work at a 3-level hierarchy (`Task → Subtask → Sub-subtask`) with automated bottom-up rollups (status, `% completed`, inherited performers, and latest deadlines) reduce coordination errors?
4. **RQ4 (Fragmented Collaboration Tools):** How much workflow friction is eliminated when task dependencies, GTD "Next Action" guidance, Admin verification (`I did that` → `I accepted it`), peer discovery, and team messaging operate in one unified web app?

---

## 4. SPECIFIC REQUIREMENTS

### Legend (Code & ID Prefixes)
- **FR** → Functional Requirements
- **CT** → Custom Task Management
- **QC** → Quick Capture / AI Smart Schedule & Priority Assistant
- **AL** → Automated Alarms & Reminders
- **PA** → Project AI GTD Planner & Assignment
- **HI** → 3-Level Hierarchy, GTD Sequencing & Rollups
- **NW** → Live Workload, Peer Networking & Messaging
- **NFR** → Non-Functional Requirements

### 4.1 Functional Requirements (FR)

| Requirement Category | Code & ID | Description / Functional Details |
| :--- | :--- | :--- |
| **Custom Task Management** | `FR-CT-01` to `FR-CT-04` | Manually create, view, star, complete, and delete personal tasks on the Dashboard. Set priority (`High`, `Medium`, `Low`), optional scheduled `HH:mm` time, and filter views (`Active` / `All`). Sort tasks automatically by completion state, time, star, and priority. |
| **AI Smart Schedule & Priority Assistant** | `FR-QC-01` to `FR-QC-05` | Accept messy text or browser Web Speech API voice input in English (`en-US`), Bangla (`bn-BD`), or Hindi (`hi-IN`). Strip filler words via server-side Gemini AI, split bundled thoughts into separate tasks, extract 24-hour times/alarms, infer `0 → 1 → 2` subtasks, and present an editable preview before saving to Firestore/Demo state. |
| **Automated Alarm & Reminder Watcher** | `FR-AL-01` to `FR-AL-03` | Check active personal tasks with untriggered `HH:mm` alarms every 10 seconds. Play a synthesized 3-note Web Audio chime, display an on-screen toast reminder, and mark `alarmTriggered: true` to avoid repeat alerts. |
| **Project AI GTD Planner & Assignment** | `FR-PA-01` to `FR-PA-05` | Accept natural-language project prompts (EN/BN/HI text or voice) alongside member skills, live workload %, existing tasks, and a rolling 5-parameter conversation memory. Generate `0 → 1 → 2` GTD tasks with deadlines and non-circular dependencies, assign leaf tasks preferring `Free (0–40%)` over `Medium (41–70%)` matched members, and require Admin approval before saving. |
| **3-Level Hierarchy & GTD Sequencing** | `FR-HI-01` to `FR-HI-06` | Enforce strict depth `0 → 1 → 2` (`Task → Subtask → Sub-subtask`) for personal and project tasks. Lock tasks with unfinished prerequisites or children; highlight each member's GTD `Next Action`; compute `% completed` bars; auto-roll up child status (`L2 → L1 → L0`), latest child `dueDate`, and inherited leaf performers to parent cards; support member `"I did that"` → Admin `"I accepted it"` review workflow and cascade delete. |
| **Live Workload, Networking & Chat** | `FR-NW-01` to `FR-NW-06` | Manage user Profile specialty and up to 10 skills. Compute live workload (`15%` per active leaf task, preventing parent double-counting) and sync to `publicProfiles`. Discover registered users via SHA-256 email lookup or directory search, send/accept mutual connection requests and project invites, and exchange real-time 1-on-1 Direct Messages and Project Team Chat messages. |

### 4.2 Non-Functional Requirements (NFR)

| Category | Code & ID | Description / Specification |
| :--- | :--- | :--- |
| **Performance & Responsiveness** | `NFR-01` | Fast UI interaction with responsive layout across desktop and mobile viewports; AI requests include timeout safeguards and fallback model handling. |
| **Usability** | `NFR-02` | Clean, minimal interface usable immediately without a manual; clear inline labels (`Subtask`, `Sub-subtask`, `Next Action`, `Free/Medium/Busy`). |
| **Browser Compatibility** | `NFR-03` | Full SPA support on modern Google Chrome, Mozilla Firefox, Microsoft Edge, and Safari (Web Speech API supported in Chromium/Safari browsers). |
| **Reliability & Security** | `NFR-04` | Cloud Firestore persistence across tabs/sessions with strict Firestore Security Rules and server-side API key isolation (`GEMINI_API_KEY` kept strictly in server env). |

---

## 5. TEST TRACEABILITY MATRIX

| Test Case ID | Executed Test Description | Linked Requirement ID | Scope Status |
| :--- | :--- | :--- | :--- |
| `TC-CT-01` | Create personal task manually with priority, star, time, and verify Active/All filter sorting | `FR-CT-01` to `04` | **In Scope** |
| `TC-QC-01` | Submit messy multilingual brain dump, verify AI extracts sorted tasks/subtasks in editable preview before saving | `FR-QC-01` to `05` | **In Scope** |
| `TC-AL-01` | Set task alarm time and verify 10s watcher triggers toast + chime and marks `alarmTriggered` | `FR-AL-01` to `03` | **In Scope** |
| `TC-PA-01` | Run Project AI planner and verify lowest-workload `Free` teammate selection and Admin confirmation gate | `FR-PA-01` to `05` | **In Scope** |
| `TC-HI-01` | Verify max depth 2 cap, parent `%` progress, latest due-date/performer inheritance, and leaf auto-completion rollup | `FR-HI-01` to `06`, `NFR-04` | **In Scope** |
| `TC-NW-01` | Verify SHA-256 email/directory lookup, mutual connection accept, live workload % update, and 1-on-1 / project chat | `FR-NW-01` to `06`, `NFR-03` | **In Scope** |
| `TC-EX-01` | Attempt depth 3 sub-sub-subtask creation or unconfirmed AI auto-mutation | `FR-HI-01`, `FR-QC-05` | **REJECTED (Won't Have)** |
