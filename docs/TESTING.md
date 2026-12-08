# Testing evidence

All test scripts print a PASS/FAIL style log and save it to `docs/evidence/` with a timestamp.
Run them from the Learner Lab terminal, CloudShell or a machine with lab credentials, after `deploy.sh`.
Each log is also rendered as a screenshot in `docs/evidence/screenshots/`.

Environment: stack `taskboard` in `us-east-1`, app URL `http://taskboard-alb-2005578957.us-east-1.elb.amazonaws.com`,
ASG with t3.micro instances across us-east-1a / us-east-1b, RDS MySQL db.t3.micro. Tests run on 2026-12-06 and 2026-12-08.

Deployment screenshots: [CloudFormation outputs](evidence/01-cloudformation-outputs.png),
[`/health` via the ALB](evidence/02-health-check.png), [web UI with tasks](evidence/03-web-ui-tasks.png).

## 0. Automated tests (no AWS needed)
`cd app && npm test` → 8 tests: health, CRUD flow, auth 401s, validation 400s, SQL-injection text stored safely,
404 + security headers, partial-update validation. **Result: 8/8 pass, 0 fail** (Node v26.14.0, 2026-12-08).
Log: [00-unit-tests-20261208-224048.txt](evidence/00-unit-tests-20261208-224048.txt) ·
Screenshot: [00-unit-tests.png](evidence/screenshots/00-unit-tests.png)

## 1. Functionality: `./scripts/smoke-test.sh`
Log: [01-functionality-20261206-151311.txt](evidence/01-functionality-20261206-151311.txt) ·
Screenshot: [01-functionality.png](evidence/screenshots/01-functionality.png)

| # | Test | Expected | Result | Evidence |
|---|---|---|---|---|
| 1.1 | `GET /health` via ALB | `200 {"status":"ok","database":"up"}` | PASS: `200 {"status":"ok","database":"up"}` | [log](evidence/01-functionality-20261206-151311.txt), [screenshot](evidence/02-health-check.png) |
| 1.2 | Create task `POST /api/tasks` | `201` + task JSON | PASS: task id 11 created | [log](evidence/01-functionality-20261206-151311.txt) |
| 1.3 | List, filter, search `GET /api/tasks?status=todo&q=demo` | `200`, matching items | PASS: `200`, list of 8; filter returned exactly task 11 | [log](evidence/01-functionality-20261206-151311.txt) |
| 1.4 | Update `PUT /api/tasks/:id` | `200`, status changed | PASS: `200`, status `todo` → `in_progress` | [log](evidence/01-functionality-20261206-151311.txt) |
| 1.5 | Upload attachment → S3 | `201`, object visible in S3 | PASS: `201`, `evidence.txt` (53 bytes) stored under `tasks/11/` | [log](evidence/01-functionality-20261206-151311.txt) |
| 1.6 | Download via pre-signed URL | file content returned | PASS: `200`, URL expires in 300 s, original content returned | [log](evidence/01-functionality-20261206-151311.txt) |
| 1.7 | Delete task, then GET it | `204`, then `404` | PASS: `204`, then `404 {"error":"Task not found"}` | [log](evidence/01-functionality-20261206-151311.txt) |
| 1.8 | Load balancing: repeated `/api/info` | different `instance_id` / AZ values | PASS: with 2 healthy targets, 20 requests were spread **11 / 9** over `i-099ea5b819f36b5b0` (us-east-1b) and `i-0e8541aca61978db0` (us-east-1a), alternating. (In the earlier smoke run only one instance was in service, so all 6 requests hit the same one.) | [log](evidence/01b-load-balancing-20261208-224303.txt), [screenshot](evidence/screenshots/01b-load-balancing.png) |
| 1.9 | Web UI: create, change status, attach, download, delete | works in browser | UI loads through the ALB and lists tasks, "Served by i-068589d88da90ea38 (us-east-1a)"; full flow shown in demo video | [screenshot](evidence/03-web-ui-tasks.png) |

## 2. Data persistence: `./scripts/persistence-test.sh`
Log: [02-persistence-20261206-151920.txt](evidence/02-persistence-20261206-151920.txt) ·
Screenshot: [02-persistence.png](evidence/screenshots/02-persistence.png)

| # | Test | Expected | Result | Evidence |
|---|---|---|---|---|
| 2.1 | Write marker task, scale ASG to **0** (all EC2 terminated), scale back to 2 | Same task counts, marker task present | PASS: ALB returned `503` with 0 instances; after scale-up stats identical (`total 9`, 6 todo / 3 in progress) and marker task id 13 present | [log](evidence/02-persistence-20261206-151920.txt) |
| 2.2 | Instance IDs before vs after | Completely different instances | PASS: before `i-073086bdaea186e82`; after `i-0436febc9e096c601` (1a) and `i-0df9ff4a8679958c8` (1b) | [log](evidence/02-persistence-20261206-151920.txt) |
| 2.3 | Attachment still downloadable after replacement | `200`, same content | PASS: attachment uploaded 2026-12-06 downloaded on 2026-12-08 from completely new instances: `200`, same content | [log](evidence/05-supplementary-checks-20261208-221033.txt), [screenshot](evidence/screenshots/05-supplementary-checks.png) |
| 2.4 | (Optional) RDS manual snapshot → restore to new instance | Same rows in restored DB | PASS: manual snapshot ready in 186 s, restored to new private, encrypted `taskboard-restore-test` in 676 s; queried from inside the VPC via SSM: original **9 tasks (max id 13)**, restored **9 tasks (max id 13)**. Restore instance and snapshot deleted afterwards | [log](evidence/02b-rds-snapshot-restore-20261208-223956.txt), [screenshot](evidence/screenshots/02b-rds-snapshot-restore.png) |

## 3. Security: `./scripts/security-test.sh`
Log: [03-security-20261206-151720.txt](evidence/03-security-20261206-151720.txt) ·
Screenshot: [03-security.png](evidence/screenshots/03-security.png)

| # | Test | Expected | Result | Evidence |
|---|---|---|---|---|
| 3.1 | Write without / with wrong API key | `401` | PASS: POST no key `401`, POST wrong key `401`, DELETE no key `401` | [log](evidence/03-security-20261206-151720.txt) |
| 3.2 | Invalid input, malformed JSON, non-numeric id | `400` | PASS: empty title `400`, invalid status `400`, malformed JSON `400`, non-numeric id `400` | [log](evidence/03-security-20261206-151720.txt) |
| 3.3 | SQL injection string in search | `200`, no extra rows, table intact | PASS: `200 {"count":0,"items":[]}` (parameterised queries) | [log](evidence/03-security-20261206-151720.txt) |
| 3.4 | Direct access to `EC2-public-IP:3000` and `:22` | Timeout (SG blocks) | PASS: port 3000 timed out (`000`), port 22 no response | [log](evidence/03-security-20261206-151720.txt) |
| 3.5 | RDS `PubliclyAccessible=false`, `StorageEncrypted=true`, private IP | as stated | PASS: `PubliclyAccessible False`, `StorageEncrypted True`, endpoint resolves to `10.0.12.213`; DB SG allows 3306 only from the app SG, app SG allows 3000 only from the ALB SG | [log](evidence/03-security-20261206-151720.txt) |
| 3.6 | Anonymous S3 object URL | `403 AccessDenied` | PASS: `403` | [log](evidence/03-security-20261206-151720.txt) |
| 3.7 | S3 Block Public Access + encryption on | all `true`, AES256 | PASS: all four Block Public Access settings `True`, SSE `AES256` | [log](evidence/03-security-20261206-151720.txt) |
| 3.8 | Secrets only in Secrets Manager; repo grep for keys | nothing found | PASS: `taskboard/db-credentials` and `taskboard/api-key` in Secrets Manager; repo grep "none found" | [log](evidence/03-security-20261206-151720.txt) |
| 3.9 | Security headers (`X-Content-Type-Options`, CSP, no `X-Powered-By`) | present | PASS: CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` present; `X-Powered-By` absent | [log](evidence/03-security-20261206-151720.txt), [headers log](evidence/05-supplementary-checks-20261208-221033.txt) |
| 3.10 | Rate limiting: >120 requests/min | `429` | PASS: 300 quick requests → **240 × `200`, 60 × `429`** (120 per instance × 2 instances); after 60 s requests are accepted again (`200`) | [log](evidence/03b-rate-limit-20261208-224421.txt), [screenshot](evidence/screenshots/03b-rate-limit.png) |

Rate-limit check (optional): `for i in $(seq 130); do curl -s -o /dev/null -w '%{http_code}\n' $URL/api/tasks; done | sort | uniq -c`

## 4. Failure / recovery: `./scripts/failure-recovery-test.sh [instance|app|db|s3]`

| # | Scenario | Expected | Measured | Evidence |
|---|---|---|---|---|
| 4.1 | Terminate one EC2 instance | Site stays up (most/all probe requests 200); ASG launches replacement; 2 healthy targets again | PASS: no full outage. 60 s probe: **25 OK / 4 failed** (requests in flight to the dying instance). Terminated 14:57:55 UTC; replacement `i-06f7210f8f088894a` healthy at 15:00:57 → **recovery ≈ 3 min** | [log](evidence/04-failure-recovery-instance-20261208-215751.txt), [screenshot](evidence/screenshots/04-failure-recovery-instance.png) |
| 4.2 | Stop app service on one instance (SSM) | Target marked unhealthy, traffic moves to other instance, ASG replaces it | PASS: 45 s probe **19 OK / 6 failed**; target `i-06f7210f8f088894a` marked `unhealthy`, traffic served by `i-099ea5b819f36b5b0`; ASG replaced it with `i-0cc2bd61da2e68b9a`, healthy at 15:08:38 → **recovery ≈ 7.5 min** | [log](evidence/04-failure-recovery-app-20261208-220108.txt), [screenshot](evidence/screenshots/04-failure-recovery-app.png) |
| 4.3 | Reboot RDS | `/health` degraded during reboot, recovers on its own, data intact | PASS: `/health` reported `"database":"down"` for one sample (**≈ 12 s outage**), then `up` with no app restart; stats unchanged (`total 5`), **no data loss** | [log](evidence/04-failure-recovery-db-20261206-144539.txt), [screenshot](evidence/screenshots/04-failure-recovery-db.png) |
| 4.4 | Delete S3 object, restore via versioning | Object back with original content | PASS: object deleted (head-object `404`), delete marker removed, object restored (**53 bytes**, original version) | [log](evidence/04-failure-recovery-s3-20261208-220846.txt), [screenshot](evidence/screenshots/04-failure-recovery-s3.png) |

Console screenshots to add: Target group *Targets* tab, ASG *Activity* tab ("Launching a new EC2 instance ... in
response to an unhealthy instance"), CloudWatch dashboard (HealthyHostCount dip and recovery), RDS *Events* (reboot).

## 5. Monitoring
Screenshots: CloudWatch dashboard `taskboard-dashboard`, Logs group `/taskboard/taskboard/app` with JSON access logs,
alarms list.

## Summary
| Area | Tests | Passed |
|---|---|---|
| Unit tests | 8 | 8 passed |
| Functionality | 9 | 8 passed; 1.9 shown by UI screenshot + demo video |
| Persistence | 4 | 4 passed |
| Security | 10 | 10 passed |
| Failure/recovery | 4 | 4 passed |
