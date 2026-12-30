# Raseed POS Firestore Security Spec

## 1. Data Invariants
1. Every document under `/users/{userId}/...` belongs strictly to `userId` (`ownerId == request.auth.uid == userId`).
2. Only authenticated users with verified emails (`request.auth.token.email_verified == true`) may read or write their own store data.
3. No user can read, list, create, update, or delete another user's products, sales, settings, or customer debt records (PII isolation).
4. All document IDs (`userId`, `settingId`, `productId`, `saleId`, `customerId`) match `^[a-zA-Z0-9_\-]+$` and are `<= 128` characters.
5. `ownerId`, `id`, and `createdAt` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
6. Shadow fields are rejected via strict `hasAll(...)` and `hasOnly(...)` checks on create and `affectedKeys().hasOnly(...)` on update.
7. All strings and bounded arrays (`items`, `entries`, `priceHistory`) enforce strict `.size()` upper bounds.
8. Completed POS invoices (`/sales/{saleId}`) are immutable (`allow update: if false;`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read** of `/users/u1/products/p1`.
2. **Cross-tenant read** by `u2` on `/users/u1/customers/c1` (PII leak).
3. **Unverified email write** (`email_verified: false`) to `/users/u1/products/p1`.
4. **Owner spoofing** (`ownerId: "u2"`) while writing to `/users/u1/products/p1`.
5. **Shadow field injection** (`isAdmin: true`) during product create.
6. **Oversized ID poisoning** (productId of length 200 or containing `$` / spaces).
7. **Oversized name string** (`name` length 500 > 200 limit).
8. **Invalid enum currency** (`saleCurrency: "EUR"`).
9. **Immutable ownerId hijack** on product update.
10. **Client-forged timestamp** (`updatedAt` != `request.time`) on create or update.
11. **Invoice tampering** (`update` on `/users/u1/sales/s1`).
12. **Unbounded array abuse** (`entries` list with 501 items on customer debt).
