# Security Specification — Unique Solar Design

## Data Invariants
1. Only verified Admins (`solartechse3@gmail.com` with `email_verified == true` or `admins/{uid}`) may create, update, or delete `solarPanels`, `inverters`, `siteSettings`, `licenses`, or `admins`.
2. Every document ID must match `^[a-zA-Z0-9_-]+$` and stay within 128 characters.
3. All catalog updates (`solarPanels`, `inverters`, `siteSettings`) must include `updatedBy == request.auth.uid` and `updatedAt == request.time`.
4. Non-admin clients cannot list `licenses` (preventing license enumeration), and may only `get` a single `licenses/{licenseId}` record by exact ID to check revocation status.
5. Every string field is strictly bounded by `.size()` limits (including `logoDataUrl <= 250000` bytes).
6. All writes enforce strict `keys().hasAll(...)` and `keys().hasOnly(...)` schema allowlists to reject shadow fields.
7. `licenses/{licenseId}/slots/{slotNum}` enforces numeric slot bounds (`1 <= int(slotNum) <= parent.maxDevices`) and active parent status via Master Gate lookup, prevents non-admin slot listing, and locks `deviceId` and `boundAtIso` as immutable after creation.
8. `licenseClaims/{licenseId}/slots/{slotNum}` enforces atomic single-use / bounded-device claims for pre-sync ECDSA 1-Click keys, respects parent `licenses/{licenseId}` status & `maxDevices` once synced, prevents non-admin slot listing, and locks `deviceId` and `boundAtIso` as immutable after creation.
9. `siteSettings/branding` only exposes public metadata (`licensePublicKeyJwk` ECDSA P-256 public verification key, `customerAppUrl`, and `backendApiUrl`); private signing secrets remain strictly server-side.
10. `equipmentRequests/{requestId}` validates active license ownership (or `requireLicenseForUsers == false`) on create, enforces safe image/PDF MIME allowlists (`jpeg`/`png`/`webp`/`pdf`, `<= 750000` chars, no SVG/HTML), locks initial `status == 'pending'` and `notifiedTelegram == false`, and restricts `get`, `list`, `update`, and `delete` strictly to verified Admins (isolating customer names/contacts/files).

## Red-Team Test Scenarios
1. Unauthenticated write to `solarPanels` -> PERMISSION_DENIED
2. Non-admin authenticated write to `solarPanels` -> PERMISSION_DENIED
3. Spoofed admin email with `email_verified == false` -> PERMISSION_DENIED
4. Shadow field `isVerified: true` injected on `solarPanels` create -> PERMISSION_DENIED
5. Oversized `logoDataUrl` (> 250000 chars) on `siteSettings/branding` -> PERMISSION_DENIED
6. Non-admin `list` query on `licenses`, `licenses/{id}/slots`, `licenseClaims/{id}/slots`, or `equipmentRequests` -> PERMISSION_DENIED
7. Non-admin `create` on `admins/{uid}` -> PERMISSION_DENIED
8. Client-spoofed `updatedAt` / `lastSeenAt` / `createdAt` timestamp != `request.time` -> PERMISSION_DENIED
9. Invalid document ID containing path traversal or > 128 chars -> PERMISSION_DENIED
10. Non-admin update to `siteSettings/branding` or `equipmentRequests` -> PERMISSION_DENIED
11. Invalid `phase` enum on `inverters` -> PERMISSION_DENIED
12. `updatedBy` mismatched from `request.auth.uid` -> PERMISSION_DENIED
13. Creating `licenses/{id}/slots/2` when `maxDevices == 1` or parent license is `revoked` -> PERMISSION_DENIED
14. Overwriting an existing `slots/{slotNum}` or `licenseClaims/{id}/slots/{slotNum}` with a different `deviceId` -> PERMISSION_DENIED
15. Uploading `image/svg+xml` or `text/html` data URL or oversized (> 750000 chars) attachment to `equipmentRequests` -> PERMISSION_DENIED
16. Submitting `equipmentRequests` with a revoked or nonexistent `licenseKeyId` while Paid Gate is enabled -> PERMISSION_DENIED
