# Дневник работы — work-journal/v1

The regular authenticated AVITOLOG entry point is `index.html` → owner-only **ДНЕВНИК** in the top navigation. It is a native full-width app section under the existing navigation, not a modal. The AVITOBO$$ section shows only `project=avitoboss`; previously imported Dot rows remain untouched, hidden from the AVITO interface. New synchronization into AVITO must only write AVITOBO$$ work. Calendar grouping uses Europe/Moscow; complete entries use completedAt, active entries use updatedAt. Data is never stored in browser cache or replicated through the shared CRM storage. The JavaScript identity check is not authorization: The existing exact owner identity AND current organization owner role remain required by table RLS. RPC writes remain SECURITY INVOKER. The AVITO page uses authenticated PostgREST table GET with explicit organization, owner, project, and Moscow month filters, and rejects any mixed response. No anonymous, manager, Sasha view or service role access to the RPCs. Explicit grants restrict access; no new security-definer function.

## Secure adapter (difference from Dot's HTTP API)

The AVITOLOG side uses the existing authenticated Supabase REST interface; no new server auth, no token copying, no public endpoint. The native page uses `GET /rest/v1/work_journal_entries` with `project=eq.avitoboss`, exact owner/org, selected month (completed_at or updated_at for active entries), explicit column selection and 200-row pagination. The legacy owner-only RPC remains available for backward compatibility and historical records, but the AVITO page does not call it. An authenticated owner adapter can call:

- POST `/rest/v1/rpc/read_work_journal_v1` with JSON `{"p_month":"2027-01"}`. Returns `{schema:"work-journal/v1",month:"2027-01",entries:[...]}`.
- POST `/rest/v1/rpc/upsert_work_journal_v1` with JSON `{"p_payload":{"schema":"work-journal/v1","entries":[...]}}`. Returns schema, received, changed. Keep the existing user session in the receiving app; never ship tokens or privileged keys to the other project. If a backend connector writes approved sanitized rows, require separate authorization for that backend operation; do not make the owner's bearer token a shared credential.

Each entry:
```json
{"id":"dot:dot_activity:example","source":"dot_activity","sourceId":"example","project":"dot","direction":"Контент","title":"Example","result":"Verified result","status":"done","startedAt":null,"completedAt":"2027-01-01T12:00:00Z","correctionCount":null,"elapsedMinutes":null,"activeMinutes":null,"updatedAt":"2027-01-01T12:00:00Z"}
```
Contract project = dot | avitoboss; AVITO sync accepts only avitoboss; source = dot_activity | avitoboss_activity | manual; status = done | in_progress. All keys are required; unknown numeric/time values are explicit null. Valid UTC or offset timestamps are ISO-8601. Maximum 500 entries per atomic batch. Replay on same unique (owner,org,source,sourceId,project) with same or older updatedAt does nothing; strictly newer updatedAt replaces the result. Duplicate identities in one batch fail. Do not treat Activity timestamps as measured execution duration: elapsedMinutes is floor((completedAt-startedAt)/60) only with both verified; activeMinutes separately measured. Number of corrections is null unless actually recorded. Calendar day summaries are partial when only some metrics are known, and do not mix elapsed or active durations.

Only sanitized work records can flow into the journal. No private conversations, audio/medical/family data, secret keys, client names/contacts, monetary details, unrelated project records. Don't infer missing measurements. Seed JSON should be imported only after migration and access gates have been approved and checked. No browser localStorage fallback. Owner views in the Sasha namespace cannot open this journal.

## Deployment and checks

1. Review branch and migration `backend/supabase/migrations/20270102033000_work_journal_v1.sql`. Test in non-production with an owner, manager, and anon session; duplicate replay, newer update, malformed payload and MSK boundaries.
2. Apply migration to rightful AVITOLOG database only after approval; confirm table RLS/grants and successful owner read, manager denied, anon denied. Do not expose the journal through the older shared app API.
3. Deploy updated existing web assets (`index.html`, `js/backend-sync.js`, `js/work-journal.js`, `assets/css/work-journal.css`) using normal publishing process. Verify exact production entry point, not a disconnected HTML demo.
4. Import approved sanitized seed through owner RPC; repeat import and verify unchanged count. Keep internal source IDs out of the display. Synchronization adapter writes only verified AVITOBO$$ work through the existing authorized owner-scoped upsert; don't replicate data with a public endpoint.
5. Local unit/static tests: `node --test backend/test/work-journal.test.cjs`. These do not prove live migration/deployment.

### Local verification commands
- UI/model and static integration: `node --test backend/test/work-journal.test.cjs`
- SQL execution: install pinned `@electric-sql/pglite@0.6.4` outside the repository and run `PGLITE_PATH=/path/to/node_modules/@electric-sql/pglite node --test backend/test/work-journal-db.test.cjs`. The test uses isolated synthetic roles and IDs from the existing authorized owner policy. It does not connect to the production database.
- Browser harness: `PLAYWRIGHT_PATH=/path/to/playwright/index.js CHROMIUM_PATH=/path/to/chromium node --test backend/test/work-journal-ui.test.cjs`. It extracts the button from the real entry point and uses the actual CSS/script against a mocked authorized, read-only response; rejects Dot content and tests native tab navigation.
