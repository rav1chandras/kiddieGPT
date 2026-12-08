# Student progress sync

The extension records learning activity separately from AI quota and billing
events. A parent can see progress from any device signed into the portal.

## What is recorded

| Action | Daily fields |
| --- | --- |
| A new Study Mission is built | `lessons`, `lastLesson` |
| A student finishes reading | `readingSessions`, `readingSeconds` (excludes paused time) |
| A flashcard answer is first revealed in its set | `cardsReviewed` |
| A quiz is submitted | `quizAttempts`, `quizzes` (latest 12 attempts, grades and missed questions) |
| A math problem returns usable help or a solution | `mathSolved` (no increment for a retry of a ready problem) |
| Teach Me generates written or audio output | `explains`, `tutorLessons` |
| Writing Studio finishes a review | `writingChecks` |

Switching students clears the previous student's active tools and isolates the
activity records in browser storage. Failed calls and cached results do not
count as new completions. The latest seven local calendar days are kept for
upload. Unacknowledged days are retried after connection recovery, on reopening
the panel, and while the panel is open.

## API and aggregation

- `POST /api/progress` accepts `{ childId, date, deviceId, bucket }` from a
  signed-in learning session with parental consent. The date is `YYYY-MM-DD`.
- `deviceId` is a random installation UUID, not a student ID. The server merges
  cumulative uploads per installation, then sums separate installations.
  Legacy clients without an installation ID use a shared stream. Retries and
  older snapshots do not decrease totals or duplicate quizzes.
- Parent-only `GET /api/account/progress` feeds **Progress snapshot**. Its
  overview refreshes when the parent returns focus to the page. Parent-only
  `GET /api/progress?childId=…&days=7` returns the selected child's day buckets.
- The server retains up to 730 days. It validates ownership, dates, counts, and
  quiz lengths. Worksheet and AI output samples are not sent by the extension's
  diagnostic reports; quiz content is stored only as part of study progress.

## Release verification

Run `node --test portal/scripts/progress-sync.test.js` from the repository root.
The test exercises the extension's event functions, a temporary portal database,
and the parent summary, including offline retry and a second device. To verify
the packaged extension, build it with `bash extension/build.sh` and rerun with
`PLAYWRIGHT_MODULE` pointing to an installed Playwright module with Chromium.
