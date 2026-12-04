# REQUIREMENTS ELICITATION DOCUMENT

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

## 1. CONTEXT: REQUIREMENTS DEFINITION VS. REQUIREMENTS SPECIFICATION

1. **Requirements Definition:** Plain-language statement of the services TrackFlow provides (personal AI scheduling, alarms, 3-level project breakdown, workload balancing, and team chat) and its usability constraints, written clearly for student users and project stakeholders.
2. **Requirements Specification:** Structured, testable system rules (`FR-CT`, `FR-QC`, `FR-AL`, `FR-PA`, `FR-HI`, `FR-NW`, `NFR`) used by developers and QA testers to build and verify TrackFlow.

---

## 2. RESEARCH QUESTIONS (PROJECT MOTIVATION — SEPARATE FROM SURVEYS)

1. **RQ1 (Input Overload & Planning Delay):** How effectively can multilingual natural-language AI (text and voice in English, Bangla, and Hindi) reduce the time needed to turn messy daily thoughts into an ordered, actionable task schedule?
2. **RQ2 (Unfair Team Delegation & Hidden Overload):** How can real-time cross-project workload tracking (`Free`, `Medium`, `Busy`) paired with profile skill matching help student and collaborative teams assign tasks more fairly than manual guesswork?
3. **RQ3 (Hierarchy Confusion & Manual Progress Tracking):** To what extent does capping work at a 3-level hierarchy (`Task → Subtask → Sub-subtask`) with automated bottom-up rollups (status, `% completed`, inherited performers, and latest deadlines) reduce coordination errors?
4. **RQ4 (Fragmented Collaboration Tools):** How much workflow friction is eliminated when task dependencies, GTD "Next Action" guidance, Admin verification (`I did that` → `I accepted it`), peer discovery, and team messaging operate in one unified web app?

---

## 3. REQUIREMENTS ELICITATION APPROACH SELECTION & JUSTIFICATION

### 3.1 Factors Influencing Selection
1. **Organization's Makeup:** University student development team collaborating with peer student planners and project evaluators.
2. **Political / Academic Climate:** Single-semester CSE309 timeline requiring fast, clear data-driven feature decisions without scope creep.
3. **Nature of the Project:** A web-based productivity and GTD collaboration app combining manual control, multilingual AI planning, alarms, workload balancing, and messaging.
4. **Personal Strengths & Preferences:** Preference for structured quantitative questionnaires across peers to validate feature priority before and after implementation.

### 3.2 Selected Elicitation Technique: Surveys (Google Forms)
- **Justification:** Digital Google Forms questionnaires gather structured answers quickly from busy students and teammates within a 2-day window, turning subjective opinions into measurable percentages for MoSCoW prioritization (Must-Have vs. Won't-Have).

### 3.3 Elicitation Preparation Plan
1. **Objective:** Validate personal task workflows, AI draft preview expectations, 3-level hierarchy limits, workload-aware assignment, and out-of-scope boundaries (Pre-Survey), then evaluate usability and time savings after testing TrackFlow (Post-Survey).
2. **Participants:** Student developers, peer university students, group project admins, and evaluators.
3. **Supporting Materials:** Google Forms questionnaires & Google Sheets response summaries.

---

## 4. PRE-SURVEY (ELICITATION) QUESTIONS, OPTIONS, TARGET % & JUSTIFICATIONS

| Q# | Survey Question (Google Forms) | Type & Answer Options (Target %) | Justification |
| :--- | :--- | :--- | :--- |
| **Q1** | How often do you manage personal tasks or collaborate on group projects? | **Multiple Choice:** Daily (45%), Several times a week (35%), Weekly for deadlines (15%), Rarely (5%) | Identifies target user persona to ensure features serve active student and team planners rather than rare users. |
| **Q2** | What problem slows you down most with your current task or project tools? | **Checkboxes:** Scattered Notes/WhatsApp/Messenger (75%), No team workload visibility (60%), Slow manual structuring of messy notes (55%), Heavy/bloated enterprise tools (50%) | Establishes existing user habits and proves standard tools fail to combine workload awareness, fast structuring, and chat. |
| **Q3** | How important is quick manual task management (adding tasks, setting priority, starring, and filtering Active/All)? | **Multiple Choice:** Very important — fast manual control & filters (60%), Important — clean layout (30%), Neutral (8%), Not important (2%) | Prevents over-reliance on AI by confirming users still need fast manual CRUD, starring, and status filters (`Custom Task Management`). |
| **Q4** | Would you use an AI assistant that cleans messy text or voice notes (English, Bangla, or Hindi) into prioritized, time-ordered tasks for you to review before saving? | **Multiple Choice:** Yes — especially with editable preview (70%), Yes — multilingual voice/text saves time (20%), Maybe for long notes (7%), No (3%) | Validates market demand for multilingual Quick Capture AI while justifying the mandatory user-editable preview gate before saving. |
| **Q5** | How helpful are built-in task alarms (audio chime + on-screen alert at a set time) inside the web app? | **Multiple Choice:** Very helpful — saves separate phone alarms (65%), Helpful for urgent deadlines (25%), Slightly helpful (7%), Not needed (3%) | Justifies building the automated 10-second background alarm watcher directly into the web app (`FR-AL-01..03`). |
| **Q6** | What task structure works best for breaking down larger goals without making the screen messy? | **Multiple Choice:** 3 levels `Task → Subtask → Sub-subtask` with auto progress % & due dates (75%), 2 levels with auto-progress (18%), Flat list only (5%), Unlimited 4+ nesting (2%) | Scientifically defends capping hierarchy at Level 2 (`0 → 1 → 2`) and automating parent progress/deadline rollups instead of infinite clutter. |
| **Q7** | In team projects, how useful is an AI planner that breaks down goals into GTD steps and assigns work to teammates with the lowest workload and matching skills? | **Multiple Choice:** Very useful — saves hours of planning (72%), Useful if Admin approves first (20%), Only large teams (6%), Manual only (2%) | Proves demand for the `Project AI GTD Planner` and justifies Admin-only confirmation before assigning team tasks. |
| **Q8** | How useful is blocking dependent tasks until prerequisites finish, highlighting your "Next Action," and using an Admin review flow (`I did that` → `I accepted it`)? | **Multiple Choice:** Very useful — reduces confusion & verifies work (68%), Useful for accountability (24%), Neutral (6%), Not useful (2%) | Validates GTD dependency blocking, single Next Action surfacing, and role-based submission/acceptance controls. |
| **Q9** | Does seeing teammates' live workload status (`Free` / `Medium` / `Busy`) alongside built-in peer connections and project/direct chat improve teamwork? | **Multiple Choice:** Strongly agree — fair delegation & chat in one place (74%), Agree — helpful for student teams (20%), Neutral (4%), Disagree (2%) | Justifies connecting Profile skills, live leaf-task workload calculation, mutual Network requests, and built-in chat in one platform. |
| **Q10** | Which features do you explicitly NOT want in this web app so it stays fast and easy to learn? | **Checkboxes:** Unconfirmed AI auto-deleting/changing tasks (82%), Enterprise HR/billing clutter (78%), Mandatory app store downloads (70%), Unlimited 4+ subtask nesting (65%) | Scientifically defends TrackFlow's `Won't Have` scope exclusions, protecting single-semester clarity, safety, and speed. |

---

## 5. POST-SURVEY (EVALUATION) QUESTIONS, OPTIONS, TARGET % & JUSTIFICATIONS

*Deployed after participants test the working TrackFlow prototype (`Dashboard`, `Quick Capture`, `Projects`, `Network`).*

| Q# | Post-Survey Question (Google Forms) | Type & Answer Options (Target %) | Justification for Asking |
| :--- | :--- | :--- | :--- |
| **PQ1** | After testing TrackFlow, how much time did Quick Capture & Project AI save you compared to manually typing and assigning tasks? | **Multiple Choice:** Saved a lot of time (50%+ faster) (68%), Saved a noticeable amount of time (24%), About the same (6%), Took longer (2%) | Measures real-world time reduction (`Value Addition`) to verify TrackFlow solves manual planning delays (`RQ1`). |
| **PQ2** | How accurate and fair were TrackFlow's AI task breakdowns and lowest-workload (`Free` / `Medium` / `Busy`) team assignments? | **Multiple Choice:** Very accurate & fair (64%), Mostly good with minor edits in preview (28%), Needs major edits (6%), Not accurate (2%) | Evaluates whether `pickBestAssigneeByWorkload` and the editable preview step deliver reliable delegation (`RQ2`). |
| **PQ3** | How easy was it to track progress across Tasks, Subtasks, and Sub-subtasks with automatic parent `%`, inherited dates/performers, and GTD Next Actions? | **Multiple Choice:** Very clear & easy to follow (76%), Clear after first use (18%), Slightly confusing (4%), Hard to understand (2%) | Verifies `NFR-02` (first-time usability without a manual) and confirms bottom-up hierarchy rollups reduce confusion (`RQ3`). |
| **PQ4** | Did having built-in alarms, peer discovery, live workload status, and project/direct chat in one app reduce the need to switch between external apps? | **Multiple Choice:** Yes, significantly reduced app switching (72%), Yes, somewhat reduced switching (20%), Neutral (6%), No difference (2%) | Validates whether integrating communication, alarms, and task state eliminates multi-app friction (`RQ4`). |
| **PQ5** | How smoothly did TrackFlow run on your browser when switching tabs or reloading saved tasks? | **Multiple Choice:** Fast with zero data loss (80%), Generally smooth (16%), Minor lag occasionally (4%), Noticeable errors or lost data (0%) | Empirically validates `NFR-01` (responsive speed), `NFR-03` (browser compatibility), and `NFR-04` (Firestore/state persistence). |
| **PQ6** | Overall, would you recommend TrackFlow for university group projects or daily personal planning? | **Linear Scale (1–5):** 5 – Strongly Recommend (66%), 4 – Recommend (26%), 3 – Neutral (6%), 2 – Unlikely (2%), 1 – Never (0%) | Provides overall stakeholder acceptance score and final proof of product viability for the CSE309 evaluation. |

---

## 6. EXECUTION & DIFFICULTIES ENCOUNTERED DURING ELICITATION

1. **Execution:** Digital Google Forms surveys deployed across peer student developers and team collaborators; pre-survey collected feature priorities prior to final build, and post-survey evaluated the live web app.
2. **Communication Barriers:** Respondents occasionally requested overly broad enterprise tools (e.g., payroll/HR or infinite sub-levels); `Q10` explicitly captured scope limits so the team could keep TrackFlow focused.
3. **Knowledge Limitations:** Some users initially named features instead of describing workflow pain points, which `Q2` and `PQ1` addressed by anchoring answers around concrete daily bottlenecks and time saved.
