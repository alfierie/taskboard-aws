# Demo video script (target 4:30, hard limit 3–5 min)

**Before recording:** stack deployed and healthy, smoke test already run (some tasks exist), browser tabs open:
(1) app URL, (2) CloudFormation stack, (3) EC2 → Target group targets, (4) ASG Activity, (5) RDS,
(6) S3 bucket, (7) CloudWatch dashboard, (8) terminal in the repo. API key already pasted in the UI.
Make the video link **public/unlisted** before submitting. Never show `get-api-key.sh` output or secret values.

| Time | Show on screen | Say (roughly) |
|---|---|---|
| 0:00–0:20 | Title slide or README with diagram | "Hi, I'm Diffie Alfierie Iswanto, NIU 24/533049/TK/59056. My project is TaskBoard, a task manager API with file attachments, deployed on AWS Learner Lab as a highly available, secure three-tier architecture." |
| 0:20–1:10 | Architecture diagram | "Users hit an Application Load Balancer in two public subnets across two Availability Zones. It forwards to an Auto Scaling group of EC2 instances running Node.js. The instances are stateless: tasks go to RDS MySQL in private subnets with no internet route, files go to a private, encrypted, versioned S3 bucket. Passwords and the API key are generated in Secrets Manager. CloudWatch collects logs and alarms. Everything is one CloudFormation template." |
| 1:10–2:00 | App in browser | Create a task, change status, attach a file, download it (pre-signed URL), delete one. Refresh a few times: "the header shows which instance and AZ served me, so you can see the load balancer alternating." |
| 2:00–2:45 | AWS Console walkthrough | CloudFormation *Resources* tab (quick scroll) → EC2 target group: 2 healthy targets in 2 AZs → Security groups: "ALB only port 80, app only from the ALB, DB only from the app, no SSH" → RDS: not publicly accessible, encrypted → S3: block public access on, object under `tasks/` → CloudWatch dashboard. |
| 2:45–3:40 | Failure demo | Terminal: `./scripts/failure-recovery-test.sh instance`. "I'm terminating one instance. The probe shows requests keep succeeding because the ALB routes to the other AZ." Show target group (draining/unhealthy) and ASG Activity launching the replacement (cut/fast-forward the wait). "Data is unaffected because it lives in RDS and S3." Briefly show the persistence log: scaled to zero and back, same data. |
| 3:40–4:00 | Security log | Show `security-test.sh` output: 401 without key, 400 on bad input, direct EC2 port timed out, anonymous S3 access 403. |
| 4:00–4:40 | Trade-offs (README/ARCHITECTURE table) | "Trade-offs: I chose EC2 with Auto Scaling over Lambda for control and a persistent DB connection pool, at the cost of paying for idle instances. RDS over DynamoDB because the data is relational and needs search and aggregation. Learner Lab doesn't allow Multi-AZ RDS, so the database is my single point of failure, mitigated by automated backups and tested reconnect; in production I'd enable Multi-AZ. I avoided a NAT Gateway to save budget, so instances have public IPs but security groups block all direct access; in production they'd be in private subnets. And it's HTTP only because Learner Lab has no domain for an HTTPS certificate." |
| 4:40–4:55 | Wrap up | "Everything is reproducible from the repo with deploy.sh, and cleanup.sh deletes all resources. Thanks!" |

Tips: record at 1080p, zoom the browser to 125%, speed up waiting parts (2×) and say so, keep the
console in us-east-1.
