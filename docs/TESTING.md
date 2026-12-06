# Testing evidence

All test scripts print a PASS/FAIL style log and save it to `docs/evidence/` with a timestamp.
Run them from the Learner Lab terminal or CloudShell after `deploy.sh`. **For each test, also take the
screenshots listed** and save them as `docs/evidence/<number>-<name>.png`.

> Fill in the "Result" column with what you observed and link the screenshot. Delete this note before submitting.

## 0. Automated tests (no AWS needed)
`cd app && npm test` → 8 tests: health, CRUD flow, auth 401s, validation 400s, SQL-injection text stored safely,
404 + security headers, partial-update validation. Screenshot the terminal output: `00-unit-tests.png`.

## 1. Functionality: `./scripts/smoke-test.sh`

| # | Test | Expected | Result | Evidence |
|---|---|---|---|---|
| 1.1 | `GET /health` via ALB | `200 {"status":"ok","database":"up"}` | | |
| 1.2 | Create task `POST /api/tasks` | `201` + task JSON | | |
| 1.3 | List, filter, search `GET /api/tasks?status=todo&q=demo` | `200`, matching items | | |
| 1.4 | Update `PUT /api/tasks/:id` | `200`, status changed | | |
| 1.5 | Upload attachment → S3 | `201`, object visible in S3 console | | |
| 1.6 | Download via pre-signed URL | file content returned | | |
| 1.7 | Delete task, then GET it | `204`, then `404` | | |
| 1.8 | Load balancing: repeated `/api/info` | different `instance_id` / AZ values | | |
| 1.9 | Web UI: create, change status, attach, download, delete | works in browser | | |

Screenshots: browser UI with tasks (shows "Served by i-... (us-east-1a)"), terminal log, S3 console showing the object
under `tasks/<id>/`, Postman/curl responses.

## 2. Data persistence: `./scripts/persistence-test.sh`

| # | Test | Expected | Result | Evidence |
|---|---|---|---|---|
| 2.1 | Write marker task, scale ASG to **0** (all EC2 terminated), scale back to 2 | Same task counts, marker task present | | |
| 2.2 | Instance IDs before vs after | Completely different instances | | |
| 2.3 | Attachment still downloadable after replacement | `200`, same content | | |
| 2.4 | (Optional) RDS manual snapshot → restore to new instance | Same rows in restored DB | | |

Screenshots: EC2 console showing old instances *terminated* and new ones *running*; UI showing the same tasks.

## 3. Security: `./scripts/security-test.sh`

| # | Test | Expected | Result | Evidence |
|---|---|---|---|---|
| 3.1 | Write without / with wrong API key | `401` | | |
| 3.2 | Invalid input, malformed JSON, `id=1 OR 1=1` | `400` | | |
| 3.3 | SQL injection string in search | `200`, no extra rows, table intact | | |
| 3.4 | Direct access to `EC2-public-IP:3000` and `:22` | Timeout (SG blocks) | | |
| 3.5 | RDS `PubliclyAccessible=false`, `StorageEncrypted=true`, private IP | as stated | | |
| 3.6 | Anonymous S3 object URL | `403 AccessDenied` | | |
| 3.7 | S3 Block Public Access + encryption on | all `true`, AES256 | | |
| 3.8 | Secrets only in Secrets Manager; repo grep for keys | nothing found | | |
| 3.9 | Security headers (`X-Content-Type-Options`, CSP, no `X-Powered-By`) | present | | |
| 3.10 | Rate limiting: >120 requests/min | `429` | | |

Screenshots: Security Group inbound rules (ALB, app, DB), RDS *Connectivity & security* tab, S3 *Permissions* tab,
Secrets Manager list (do **not** click "Retrieve secret value" on camera), the terminal log.

Rate-limit check (optional): `for i in $(seq 130); do curl -s -o /dev/null -w '%{http_code}\n' $URL/api/tasks; done | sort | uniq -c`

## 4. Failure / recovery: `./scripts/failure-recovery-test.sh [instance|app|db|s3]`

| # | Scenario | Expected | Measured | Evidence |
|---|---|---|---|---|
| 4.1 | Terminate one EC2 instance | Site stays up (most/all probe requests 200); ASG launches replacement; 2 healthy targets again | Downtime: __ s, recovery time: __ min | |
| 4.2 | Stop app service on one instance (SSM) | Target marked unhealthy, traffic moves to other instance, ASG replaces it | | |
| 4.3 | Reboot RDS | `/health` 503 during reboot, recovers on its own, data intact | Outage: __ s | |
| 4.4 | Delete S3 object, restore via versioning | Object back with original content | | |

Screenshots: Target group *Targets* tab (unhealthy → healthy), ASG *Activity* tab (shows "Launching a new EC2 instance
... in response to an unhealthy instance"), CloudWatch dashboard (HealthyHostCount dip and recovery),
CloudWatch alarm going to *In alarm* then *OK*, RDS *Events* (reboot).

## 5. Monitoring
Screenshots: CloudWatch dashboard `taskboard-dashboard`, Logs group `/taskboard/taskboard/app` with JSON access logs,
alarms list.

## Summary
| Area | Tests | Passed |
|---|---|---|
| Functionality | 9 | |
| Persistence | 3–4 | |
| Security | 10 | |
| Failure/recovery | 4 | |
