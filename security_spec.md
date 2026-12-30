# Security Spec — ZPL Studio Shared Catalog

## 1. Data Invariants
1. `/templates/{templateId}` and `/references/{refId}` contain **zero PII** (no emails, phone numbers, addresses, or personal identifiers). Only technical label templates and ZPL command documentation.
2. Only a **verified admin** (`request.auth != null && request.auth.token.email_verified == true` AND either bootstrapped owner email `williane.tads@gmail.com` or an existing `/admins/$(request.auth.uid)` doc) may `create`, `update`, or `delete` documents in `/templates`, `/references`, or `/admins`.
3. `id` inside `/templates/{templateId}` and `/references/{refId}` must match the path variable and obey `^[a-zA-Z0-9_\-]+$` (max 80 chars). `uid` inside `/admins/{uid}` must match the path variable and obey `^[a-zA-Z0-9_\-]+$` (max 128 chars).
4. `updatedByUid` (and `addedByUid` on `/admins`) must strictly match `request.auth.uid` on `create` and `update`.
5. `createdAt` must equal `request.time` on `create` and is **immutable** on `update`; `updatedAt` must equal `request.time` on both `create` and `update`.
6. Every string field has strict `.size()` bounds synchronized verbatim with `firebase-blueprint.json`.
7. Shadow fields (any undeclared key) are rejected via `keys().hasOnly(...)` on `create` and `affectedKeys().hasOnly(...)` on `update`.
8. `/admins/{uid}` is never blanket-readable: `get` is restricted to `request.auth.uid == uid || isAdmin()`, and `list` is restricted to `isAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated template create**: anonymous write to `/templates/t1`.
2. **Non-admin verified user template create**: signed-in non-admin writes valid template to `/templates/t2`.
3. **Spoofed admin email (unverified)**: `email: "williane.tads@gmail.com"`, `email_verified: false` writing `/templates/t3`.
4. **Shadow/ghost field on template create**: admin sends valid template + `isOfficial: true`.
5. **Identity spoofing (`updatedByUid`)**: admin creates template with `updatedByUid: "other-uid"`.
6. **Path ID poisoning**: admin writes `/templates/bad$id..with spaces`.
7. **Value poisoning (`zpl` > 120 KB)**: admin writes `/templates/big` with 130,000-byte `zpl` string.
8. **Invalid enum (`dpmm: 99` or `unit: "px"`)**: admin writes `/templates/bad-enum`.
9. **Client-forged timestamp**: admin writes `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
10. **Immutable `createdAt` modification**: admin updates existing template changing `createdAt`.
11. **Self-escalation to `/admins`**: non-admin attempts `create` at `/admins/{ownUid}`.
12. **PII / admin list scraping**: unauthenticated or non-admin runs `list` on `/admins` or `get` on `/admins/someoneElse`.
