# Security Specification — Nang Assistant

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`programs`, `memories`, `messages`, `training`, `trainingExamples`) belongs strictly to the authenticated owner where `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. Every subcollection document must have `ownerId == request.auth.uid` on create and keep `ownerId` and `createdAt` immutable on update.
3. All `createdAt` timestamps on create and `updatedAt` timestamps on create/update must equal `request.time`.
4. All path IDs (`userId`, `programId`, `memoryId`, `messageId`, `configId`, `exampleId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
5. No shadow/ghost fields are allowed (`keys().hasAll(...) && keys().hasOnly(...)` on create; `affectedKeys().hasOnly(...)` on update).

## 2. Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/programs/p1` -> DENIED.
2. Unverified email (`email_verified: false`) create on `/users/alice/programs/p1` -> DENIED.
3. Cross-tenant read (`bob` reading `/users/alice/programs/p1`) -> DENIED.
4. Cross-tenant list (`bob` listing `/users/alice/memories`) -> DENIED.
5. Owner spoofing (`bob` creating `/users/bob/programs/p1` with `ownerId: "alice"`) -> DENIED.
6. Ghost field injection on create (`isAdmin: true` in `/users/bob/programs/p1`) -> DENIED.
7. Oversized ID poisoning (1,500-char `programId`) -> DENIED.
8. Oversized string payload (`instructions` > 8000 chars) -> DENIED.
9. Client-forged timestamp (`createdAt` != `request.time`) -> DENIED.
10. Immutable field tampering on update (mutating `ownerId` or `createdAt` on `/users/bob/programs/p1`) -> DENIED.
11. Unbounded array injection (`traits` array with 25 items or non-string first item) -> DENIED.
12. Enum bypass (`visualizerTheme: "invalid_theme"` or `role: "admin"`) -> DENIED.
