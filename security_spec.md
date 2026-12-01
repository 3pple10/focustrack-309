# TrackFlow Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Owner-Only Personal Tasks & Network**: Every document in `/personalTasks/{taskId}` and `/networkPeople/{personId}` belongs strictly to `userId`/`ownerId == request.auth.uid`. No cross-user reads or writes are permitted.
2. **Creator-Only Project Admin**: When creating `/projects/{projectId}`, `adminId` must equal `request.auth.uid` and `request.auth.uid` must be in `memberIds`. Only `existing().adminId == request.auth.uid` can update or delete the project.
3. **Admin-Only Task Acceptance & Member Submission**: Inside `/projects/{projectId}/members/{memberId}` and `/projects/{projectId}/tasks/{taskId}`, non-admin collaborators can read/list only if their UID is in `memberIds`. ONLY the Project Admin (`isProjectAdmin(projectId)`) can create tasks/subtasks/sub-subtasks, edit/reassign/delete tasks, accept submitted tasks into `'done'`, or reopen `'done'`/`'submitted'` tasks. Non-admin collaborators can ONLY submit their own assigned (or unassigned) `'todo'` task for review by transitioning `'todo'` -> `'submitted'` (`affectedKeys().hasOnly(['status', 'submittedById', 'submittedByName', 'submittedAt', 'updatedAt'])`), and cannot directly mark a task `'done'`.
4. **Master Gate & Zero-Get List Queries**: Every subcollection read (`get`) and write checks the parent `/projects/{projectId}` document via `get()`/`getAfter()`. Every `allow list` rule evaluates strictly against `resource.data` (`adminId` or `memberIds`) without `get()`/`exists()` lookups.
5. **PII Isolation & Server Timestamps**: `users/{userId}` containing email, age, and gender PII is readable only by its owner. Collaborator skill matching reads only PII-free `publicProfiles` (`name`, `roleLabel`, `skills`, workload). `emailDirectory` disables `list` (`allow list: if false`). All `createdAt`/`updatedAt` timestamps must match `request.time`.
6. **Three-Level Subtask Hierarchy Cap (`depth` 0 → 1 → 2)**: Every `ProjectTask` and `PersonalTask` has `depth` in `[0, 1, 2]` (`0` = task with `parentTaskId == null`, `1` = subtask under depth `0`, `2` = sub-subtask under depth `1`). Level 3+ (`depth >= 3`) is strictly rejected on create, `parentTaskId` must reference an existing or batch-created parent task owned by the same user/project at `depth - 1`, and hierarchy fields (`parentTaskId`, `depth`) are immutable after creation.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on User Create**: Including `isAdmin: true` in `/users/{uid}` create payload.
2. **Unverified Email Bypass**: Attempting any write with `request.auth.token.email_verified == false`.
3. **Cross-User Task Read/Write**: User B reading or updating User A's `/personalTasks/{taskId}`.
4. **Non-Admin Project Deletion**: A collaborator (not `adminId`) attempting `DELETE /projects/{projectId}`.
5. **Non-Admin Task Creation / Self-Acceptance / Tampering**: A collaborator attempting `CREATE`, `DELETE`, or `UPDATE` on `/projects/{projectId}/tasks/{taskId}` to change `title`, `assigneeMemberId`, `dueDate`, `dependsOnTaskIds`, directly set `status: 'done'` without Admin acceptance, or submit another user's assigned task.
6. **Non-Admin Member Removal**: A collaborator attempting `DELETE /projects/{projectId}/members/{memberId}`.
7. **Oversized Document ID Poisoning**: Creating a document with a 200-character ID or invalid characters (`../foo`).
8. **Unbounded Array / Invalid Element Type**: Creating a project with > 25 `memberIds` or non-string entries.
9. **Spoofed Timestamps**: Passing future/past client timestamps (`createdAt != request.time`).
10. **Immutable Field Tampering**: Updating `userId`, `ownerId`, `adminId`, or `createdAt` on an existing document.
11. **Email Directory Scraping**: Executing `LIST /emailDirectory`.
12. **Blanket Team Chat Injection**: Non-member sending or deleting messages in `/projects/{projectId}/messages/{messageId}`, or mutating an existing message (`UPDATE`).
13. **Connection Request Spoofing & Mutual Write Guard**: Sending a `networkRequests` doc with `senderId != request.auth.uid`, accepting your own outgoing request, or creating a mutual `networkPeople` doc for another owner without atomically transitioning a valid pending `networkRequests` doc to `accepted` (`getAfter`).
14. **Direct Message Eavesdropping / Mutation**: Reading, listing, or sending `/directMessages/{messageId}` when `request.auth.uid` is not in `participantIds`, or updating an existing direct message.
15. **Project Invitation Spoofing & Uninvited Join**: Non-admin creating `/projectInvites/{inviteId}`, inviting someone without being `adminId`, or joining `/projects/{projectId}` (`memberIds` or `members/{memberId}`) without atomically accepting a pending `projectInvites` doc addressed to `request.auth.uid`.
16. **Subtask Depth > 2 / Orphaned Subtask Spoofing**: Creating a task with `depth >= 3`, attaching a child to a Level 2 task, creating a subtask with `depth in [1, 2]` and `parentTaskId == null`, or mutating `parentTaskId`/`depth` on update.
