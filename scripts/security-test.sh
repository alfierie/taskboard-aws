#!/usr/bin/env bash
# Security tests: auth, input validation, network isolation, S3 privacy, secret handling.
source "$(dirname "$0")/common.sh"
URL="${URL:-$(app_url)}"
LOG="$EVIDENCE_DIR/03-security-$(date +%Y%m%d-%H%M%S).txt"
exec > >(tee "$LOG") 2>&1
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1 (got $2)"; else echo "FAIL  $1 (expected $3, got $2)"; fi; }
echo "Run at $(date -u +%FT%TZ) against $URL"

step "1. Authentication on write endpoints"
check "POST without API key -> 401"   "$(code -X POST -H 'Content-Type: application/json' -d '{"title":"x"}' "$URL/api/tasks")" 401
check "POST with wrong API key -> 401" "$(code -X POST -H 'x-api-key: wrong' -H 'Content-Type: application/json' -d '{"title":"x"}' "$URL/api/tasks")" 401
check "DELETE without API key -> 401" "$(code -X DELETE "$URL/api/tasks/1")" 401

step "2. Input validation"
KEY="$(api_key)"
check "Empty title -> 400"     "$(code -X POST -H "x-api-key: $KEY" -H 'Content-Type: application/json' -d '{"title":""}' "$URL/api/tasks")" 400
check "Invalid status -> 400"  "$(code -X POST -H "x-api-key: $KEY" -H 'Content-Type: application/json' -d '{"title":"a","status":"hacked"}' "$URL/api/tasks")" 400
check "Malformed JSON -> 400"  "$(code -X POST -H "x-api-key: $KEY" -H 'Content-Type: application/json' -d '{bad' "$URL/api/tasks")" 400
check "Non-numeric id -> 400"  "$(code "$URL/api/tasks/1%20OR%201=1")" 400
echo "SQL injection attempt in search (parameterised queries, should return 200 with no extra rows):"
curl -s "$URL/api/tasks?q=%27%20OR%20%271%27=%271" | head -c 300; echo

step "3. Security headers (helmet)"
curl -sI "$URL/" | grep -iE 'x-content-type-options|x-frame-options|content-security-policy|strict-transport|x-powered-by' || true

step "4. Network isolation"
IP="$(aws ec2 describe-instances --filters "Name=tag:aws:autoscaling:groupName,Values=$(output AutoScalingGroupName)" "Name=instance-state-name,Values=running" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)"
echo "Trying app port 3000 directly on instance public IP $IP (should time out: SG allows ALB only)"
check "Direct EC2:3000 blocked" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://$IP:3000/health" || true)" 000
echo "Trying SSH port 22 (no rule, should time out):"
if nc -z -w 5 "$IP" 22 >/dev/null 2>&1; then echo "FAIL  port 22 open"; else echo "PASS  port 22 closed (no response)"; fi
DB="$(output DatabaseEndpoint)"
echo "RDS endpoint $DB resolves to a private IP only:"; getent hosts "$DB" || nslookup "$DB" || true
aws rds describe-db-instances --db-instance-identifier "$STACK_NAME-mysql" --query 'DBInstances[0].{PubliclyAccessible:PubliclyAccessible,StorageEncrypted:StorageEncrypted,MultiAZ:MultiAZ}' --output table
echo "Security group rules:"
aws ec2 describe-security-groups --filters "Name=tag:aws:cloudformation:stack-name,Values=$STACK_NAME" --query 'SecurityGroups[].{Name:GroupName,Inbound:IpPermissions[].{Port:FromPort,From:join(`,`,[IpRanges[].CidrIp,UserIdGroupPairs[].GroupId][])}}' --output json

step "5. S3 bucket is private"
BUCKET="$(output AttachmentsBucketName)"
KEY_OBJ="$(aws s3api list-objects-v2 --bucket "$BUCKET" --max-items 1 --query 'Contents[0].Key' --output text)"
check "Anonymous GET of an object -> 403" "$(code "https://$BUCKET.s3.amazonaws.com/$KEY_OBJ")" 403
aws s3api get-public-access-block --bucket "$BUCKET" --output table
aws s3api get-bucket-encryption --bucket "$BUCKET" --query 'ServerSideEncryptionConfiguration.Rules[0]' --output table

step "6. Secrets are not in code or instance config"
echo "Secrets in Secrets Manager:"; aws secretsmanager list-secrets --query "SecretList[?starts_with(Name,'$STACK_NAME/')].Name" --output table
echo "Searching the repository for credential patterns (should print nothing):"
grep -rnE 'AKIA[0-9A-Z]{16}|aws_secret_access_key|password *[:=] *["'\''][^"'\'' ]+' "$(dirname "$0")/.." --include='*.js' --include='*.yaml' --include='*.json' --include='*.md' --exclude-dir=node_modules || echo "none found"
echo "Evidence saved to $LOG"
