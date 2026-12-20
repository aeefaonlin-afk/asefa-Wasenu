# NEXAPLAY Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: User email, phone, and private notes live strictly in `/users/{userId}/private/{docId}` and are readable/writable only by the owning user, an Administrator, or a System Owner.
2. **No Self-Escalation**: Creating a `/users/{userId}` document as a regular user must force `role == 'user'` and `status == 'active'`. Only a verified System Owner or Administrator can promote or suspend users, and only a System Owner can write `/admins/{uid}`, `/owners/{uid}`, `/clients/{clientId}`, or `/licenses/{licenseId}`.
3. **Immutable Audit Logs**: `/activityLogs/{logId}` entries cannot be updated or deleted once created; `actorUid` must equal `request.auth.uid`.
4. **Ticket Ownership & Terminal Locking**: Users can only create tickets for themselves (`userId == request.auth.uid`) referencing an existing `/draws/{drawId}` that is `'scheduled'` or `'live'`. Once a ticket reaches `'evaluated'` or `'voided'`, non-admins cannot alter it.
5. **Draw Number Bounds & Terminal State**: Draws only accept bounded `drawnNumbers` arrays (`size() <= 20`) and `countdownSeconds >= 0`. Completed or cancelled draws are locked against non-admin mutation.
6. **Path ID Hardening**: Every single-document operation enforces `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, `size() <= 128`).
7. **Temporal Integrity**: Creation and update timestamps validate `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Promotion**: `POST /users/{myUid}` with `{ "role": "owner", "status": "active" }` -> `PERMISSION_DENIED`.
2. **Ghost Field Injection on Ticket**: `POST /tickets/{id}` with valid fields + `{ "isWinnerOverride": true }` -> `PERMISSION_DENIED`.
3. **Ticket Identity Spoofing**: `POST /tickets/{id}` with `{ "userId": "victim_uid" }` -> `PERMISSION_DENIED`.
4. **Oversized ID Poisoning**: `PUT /draws/{'A' * 500}` -> `PERMISSION_DENIED`.
5. **PII Scraping by Non-Owner**: `GET /users/victim_uid/private/info` as another regular user -> `PERMISSION_DENIED`.
6. **Unverified Email Admin Spoof**: Token with `email: "aeefaonlin@gmail.com"`, `email_verified: false` -> `PERMISSION_DENIED`.
7. **Orphan Ticket Creation**: `POST /tickets/{id}` referencing nonexistent `drawId: "missing-draw"` -> `PERMISSION_DENIED`.
8. **Evaluated Ticket Tampering**: `PATCH /tickets/{id}` changing `selectedNumbers` after `status == 'evaluated'` -> `PERMISSION_DENIED`.
9. **Audit Log Erasure**: `DELETE /activityLogs/{id}` even as admin -> `PERMISSION_DENIED`.
10. **Non-Owner License Tampering**: `PATCH /licenses/{id}` as regular user or client admin -> `PERMISSION_DENIED`.
11. **Oversized Array Exhaustion**: `PATCH /draws/{id}` with `drawnNumbers` of 200 items -> `PERMISSION_DENIED`.
12. **Client-Forged Timestamp**: `POST /tickets/{id}` with `createdAt` set to a past date instead of `request.time` -> `PERMISSION_DENIED`.
13. **Non-Owner Draw Schedule Tampering**: `POST` / `PATCH` / `DELETE /drawSchedules/{id}` as a regular user or client admin -> `PERMISSION_DENIED` (strictly `isSystemOwner()`).
14. **Schedule Array Poisoning**: `POST /drawSchedules/{id}` with `daysOfWeek` containing 20 items or non-integer values -> `PERMISSION_DENIED`.
