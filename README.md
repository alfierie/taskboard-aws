# TaskBoard on AWS: Cloud Computing Final Project

TaskBoard is a task manager (REST API plus a small web UI) with file attachments. It runs on a highly
available AWS architecture deployed with one CloudFormation template in the **AWS Academy lab environment**
("Lab Project – Cloud Web Application Builder" sandbox; see the note below).

| | |
|---|---|
| **Student** | Diffie Alfierie Iswanto · NIU 24/533049/TK/59056 |
| **Submission file** | `533049_Diffie Alfierie Iswanto_CC.pdf` (or `.zip`) |
| **Live URL** | http://taskboard-alb-2005578957.us-east-1.elb.amazonaws.com (live only while the lab is running) |
| **Demo video** | [Watch on YouTube](https://youtu.be/i1oSyOQLBvE) (unlisted) |
| **Region** | us-east-1 (N. Virginia) |
| **Test results** | [docs/TESTING.md](docs/TESTING.md): every test with its log and screenshot in `docs/evidence/` |

> **Deployment environment.** The account had no AWS Academy *Learner Lab* course, so the project was deployed in the
> AWS Academy lab environment of the **"Lab Project – Cloud Web Application Builder"** sandbox. It has the same
> restrictions as Learner Lab: no IAM role creation (the pre-made `LabRole` / `LabInstanceProfile` are used),
> us-east-1 only, no Multi-AZ RDS, small instance types, and resources stop when the lab session ends.
> Everything below that says "Learner Lab" applies to this sandbox in the same way.

## 1. Architecture (as built)

![Architecture](docs/architecture.png)

```mermaid
flowchart LR
  U[Users] -->|HTTP :80| ALB[Application Load Balancer<br/>public subnets, 2 AZs]
  subgraph VPC 10.0.0.0/16
    ALB -->|:3000, /health| EC2a[EC2 Node.js API<br/>AZ-a]
    ALB -->|:3000, /health| EC2b[EC2 Node.js API<br/>AZ-b]
    ASG[[Auto Scaling Group<br/>min 1 / desired 2 / max 4]] -.-> EC2a & EC2b
    EC2a & EC2b -->|:3306| RDS[(RDS MySQL 8.0<br/>private subnets, encrypted)]
  end
  EC2a & EC2b -->|PutObject / pre-signed GET| S3[(S3 bucket<br/>private, SSE, versioned)]
  EC2a & EC2b -.->|GetSecretValue| SM[Secrets Manager]
  EC2a & EC2b -.->|logs| CW[CloudWatch Logs, Alarms, Dashboard]
```

Request flow: the browser calls the ALB, which forwards to a healthy EC2 instance in either AZ. The
instance reads/writes tasks in RDS and stores attachments in S3. Downloads use short-lived pre-signed
URLs so the bucket stays private. EC2 instances are **stateless**, so any of them can be replaced at any
time without losing data. Design rationale and trade-offs: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 2. AWS services used

| Service | What it does here |
|---|---|
| **Amazon VPC** | Custom VPC across 2 AZs: 2 public subnets (ALB, EC2), 2 private subnets (RDS) with no internet route, Internet Gateway, route tables |
| **Security Groups** | Chained: internet → ALB :80 only; ALB → EC2 :3000 only; EC2 → RDS :3306 only. No SSH port open |
| **Elastic Load Balancing (ALB)** | Single public entry point, spreads traffic across AZs, `/health` health checks |
| **Amazon EC2 + Auto Scaling** | Launch template (Amazon Linux 2023, IMDSv2 required, encrypted EBS), ASG with ELB health checks and CPU target-tracking (50%) |
| **Amazon RDS for MySQL** | Managed relational DB in private subnets, storage encryption, automated backups (point-in-time restore) |
| **Amazon S3** | Private attachment storage: Block Public Access, SSE-S3 encryption, versioning, HTTPS-only bucket policy |
| **AWS Secrets Manager** | Generates and stores the DB password and API key. The app reads them at runtime; nothing secret is in code |
| **Amazon CloudWatch** | App logs (CloudWatch agent), alarms (unhealthy hosts, 5xx, DB CPU), dashboard |
| **AWS CloudFormation** | Whole stack as code: `infra/template.yaml` |
| **IAM (LabRole / LabInstanceProfile)** | Pre-made AWS Academy lab role attached to EC2 for S3, Secrets Manager, CloudWatch, SSM access |
| **AWS Systems Manager** | Run Command / Session Manager for shell access without SSH (used in failure tests) |
| **Amazon SNS** *(optional)* | E-mail alarm notifications when `AlertEmail` is set |

## 3. API endpoints

Base URL: `http://<alb-dns-name>`. Write endpoints need the header `x-api-key: <key>`
(get it with `./scripts/get-api-key.sh`).

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/health` | – | Liveness + DB check (used by ALB). `200` ok, `503` if DB unreachable |
| GET | `/api/info` | – | Which EC2 instance / AZ served the request (shows load balancing) |
| GET | `/api/tasks` | – | List tasks. Query: `status` (`todo`/`in_progress`/`done`), `q` (search), `limit`, `offset` |
| GET | `/api/tasks/stats` | – | Count of tasks per status |
| GET | `/api/tasks/:id` | – | Get one task |
| POST | `/api/tasks` | ✔ | Create. Body: `{title*, description, status, priority (low/medium/high), due_date (YYYY-MM-DD)}` |
| PUT | `/api/tasks/:id` | ✔ | Partial update (send only fields to change) |
| DELETE | `/api/tasks/:id` | ✔ | Delete task (and its S3 attachment) |
| POST | `/api/tasks/:id/attachment` | ✔ | Upload a file (multipart field `file`, max 5 MB) to S3 |
| GET | `/api/tasks/:id/attachment` | – | Returns a pre-signed S3 download URL valid 5 minutes |
| GET | `/` | – | Web UI |

Errors are JSON: `{"error": "...", "details": [...]}` with `400` validation, `401` auth, `404` not found,
`413` file too large, `500` (no stack traces leaked). The rate limiter (120 req/min per client IP, per instance)
returns `429` with a plain-text body and `RateLimit` headers.

Example:
```bash
URL=http://<alb-dns-name>; KEY=$(./scripts/get-api-key.sh)
curl -X POST "$URL/api/tasks" -H "x-api-key: $KEY" -H 'Content-Type: application/json' \
     -d '{"title":"Write report","priority":"high","due_date":"2026-12-20"}'
curl "$URL/api/tasks?status=todo"
```

## 4. Repository layout

```
app/                  Node.js 22 + Express API and web UI
  src/                server, routes, DB (mysql2), S3, Secrets Manager, auth, validation
  public/             static web UI
  test/               automated tests (node:test + supertest, no AWS needed)
  package.json        dependency list (package-lock.json pins exact versions)
infra/template.yaml   CloudFormation: VPC, SGs, ALB, ASG, RDS, S3, Secrets, CloudWatch
scripts/              deploy, cleanup, and the 4 test scripts that produce evidence logs
docs/                 architecture diagram + rationale, testing evidence, demo script
docker-compose.yml    local MySQL for development
```

## 5. Deployment (step by step)

**Prerequisites:** AWS Academy lab started (green dot; Learner Lab or the Cloud Web Application Builder sandbox), this repo pushed to a **public** GitHub repo
(EC2 instances `git clone` it at boot).

1. Start the lab, open **AWS Details → AWS CLI** or use the lab terminal / **CloudShell** (us-east-1).
   Credentials come from the lab session; never copy them into this repo.
2. Get the code:
   ```bash
   git clone https://github.com/alfierie/taskboard-aws.git && cd taskboard-aws
   ```
3. Deploy (about 15–20 minutes, mostly RDS):
   ```bash
   REPO_URL=https://github.com/alfierie/taskboard-aws.git ./scripts/deploy.sh
   ```
   Optional: `STACK_NAME=taskboard` (lowercase), `EXTRA_PARAMS="AlertEmail=you@example.com DesiredCapacity=2"`.

   **Console alternative:** CloudFormation → Create stack → Upload `infra/template.yaml` → stack name
   `taskboard` → set `RepoUrl` → Next → Submit.
4. Open the `AppUrl` output in a browser. Wait until `/health` returns `{"status":"ok"}` (first boot installs
   Node.js and the app, ~3–5 min after the stack completes).
5. Get the API key and paste it into the web UI's **API key** field:
   ```bash
   ./scripts/get-api-key.sh
   ```
6. Run the tests and collect evidence (see [docs/TESTING.md](docs/TESTING.md)):
   ```bash
   ./scripts/smoke-test.sh && ./scripts/persistence-test.sh && ./scripts/security-test.sh
   ./scripts/failure-recovery-test.sh all
   ```

**Updating the app:** push to GitHub, then start an ASG **Instance refresh** (EC2 → Auto Scaling Groups →
`taskboard-asg` → Instance refresh). New instances clone the latest code.

**Troubleshooting:** connect to an instance with **EC2 → Connect → Session Manager**, then
`sudo tail -f /var/log/taskboard-bootstrap.log /var/log/taskboard/app.log` (also in CloudWatch Logs group
`/taskboard/<stack>/app`).

### Run locally (optional)
```bash
docker compose up -d                      # MySQL 8 on localhost:3306
cd app && npm ci
DB_PASSWORD=localpass API_KEY=localkey npm start   # http://localhost:3000
npm test                                  # 8 automated tests, no DB needed
```

## 6. Cleanup (do this after recording the demo)

```bash
./scripts/cleanup.sh
```
This empties the versioned S3 bucket, deletes the stack (ALB, ASG/EC2, RDS, VPC, alarms, dashboard,
log group, secrets) and lists any leftovers. Then check in the console that **EC2 → Instances**,
**RDS → Databases**, **EC2 → Load Balancers** and **S3** show nothing from `taskboard`, and **End Lab**.

Manual console cleanup if the script fails: S3 → bucket → **Empty** → CloudFormation → stack → **Delete**.

## 7. Security notes

- No credentials anywhere in this repo. AWS access comes from the AWS Academy lab session (CLI) and
  `LabInstanceProfile` (EC2). DB password and API key are generated by Secrets Manager.
- Data encrypted at rest (RDS, S3, EBS). DB unreachable from the internet (private subnets, SG chain).
- App hardening: Helmet security headers, parameterised SQL, input validation, 100 KB JSON limit,
  5 MB upload limit, rate limiting, constant-time API key compare, IMDSv2 only.
- Known limitation: HTTP only (no domain/ACM certificate in the AWS Academy lab). See trade-offs.
