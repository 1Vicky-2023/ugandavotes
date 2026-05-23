# Security Specification - Uganda Votes

## Data Invariants

1. **Poll Integrity**: A poll can only have its `totalVotes` incremented by exactly 1 when a valid vote is cast.
2. **Candidate Integrity**: A candidate's `voteCount` must match the number of votes cast for them. In rules, we enforce that an update only increments by 1.
3. **Voting Uniqueness (Special Polls)**: In "special" polls, a registration number (EligibleId) can only be used to vote once. The `voted` field must transition from `false` to `true` and never back.
4. **Voting Uniqueness (Standard Polls)**: In standard polls, a user can only vote once per day, enforced by the `dailyVotes/{date_uid}` unique path.
5. **Role Security**: Only users with `isAdmin: true` in their profile (verified in Firestore) can perform administrative actions (create/delete polls, add eligible IDs).
6. **Immutable ID Mapping**: In special polls, the `isSpecial` flag on the vote must match the `isSpecial` status of the parent poll.

## The "Dirty Dozen" Payloads (Adversarial Test Cases)

| ID | Title | Method | Path | Payload | Expected |
|----|-------|--------|------|---------|----------|
| 1 | Unauth Standard Vote | CREATE | `polls/p1/votes/anon` | `{ candidateId: 'c1', isSpecial: false }` | DENIED |
| 2 | Registration Status Reset | UPDATE | `polls/p1/eligibleIds/REG123` | `{ voted: false }` | DENIED |
| 3 | Vote Counter Jump | UPDATE | `polls/p1` | `{ totalVotes: 999999 }` | DENIED |
| 4 | Candidate View Counter Poison | UPDATE | `polls/p1/candidates/c1` | `{ viewCount: "lots" }` | DENIED |
| 5 | Eligible ID Injection | CREATE | `polls/p1/eligibleIds/FAKEID` | `{ id: 'FAKEID', voted: false }` | DENIED |
| 6 | Poll Mode Escalation | UPDATE | `polls/p1` | `{ isSpecial: true }` | DENIED |
| 7 | Global Setting Wipe | DELETE | `settings/global` | `{}` | DENIED |
| 8 | Spoofed Special Vote | CREATE | `polls/p1/votes/vid` | `{ candidateId: 'c1', isSpecial: true }` (where poll is not special) | DENIED |
| 9 | Mass PII Scraping | LIST | `users` | `where('isAdmin', '==', true)` | DENIED |
| 10 | Immutable CreatedAt Change | UPDATE | `polls/p1/comments/com1` | `{ createdAt: timestamp }` | DENIED |
| 11 | Transaction Bypass | UPDATE | `polls/p1/candidates/c1` | `{ voteCount: 100 }` | DENIED |
| 12 | Registration Document Poisoning | UPDATE | `polls/p1/eligibleIds/REG1` | `{ junkField: "huge string..." }` | DENIED |

## Test Runner (Security Proving Grounds)

The `firestore.rules.test.ts` will verify these DENIED outcomes.
