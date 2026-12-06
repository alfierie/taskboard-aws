#!/usr/bin/env bash
# Data persistence test: write data, destroy ALL app servers, bring new ones up, prove data survived.
# Data lives in RDS (tasks) and S3 (files), not on the stateless EC2 instances.
source "$(dirname "$0")/common.sh"
URL="${URL:-$(app_url)}"; KEY="$(api_key)"; ASG="$(output AutoScalingGroupName)"
LOG="$EVIDENCE_DIR/02-persistence-$(date +%Y%m%d-%H%M%S).txt"
exec > >(tee "$LOG") 2>&1
echo "Run at $(date -u +%FT%TZ) against $URL"

step "1. Write a marker task"
MARK="persistence-check-$(date +%s)"
RESP="$(curl -sS -H 'Content-Type: application/json' -H "x-api-key: $KEY" -X POST "$URL/api/tasks" -d "{\"title\":\"$MARK\"}")"
echo "$RESP"; ID="$(echo "$RESP" | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')"
BEFORE="$(curl -sS "$URL/api/tasks/stats")"; echo "Stats before: $BEFORE"
echo "Instances before:"; aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names "$ASG" --query 'AutoScalingGroups[0].Instances[].[InstanceId,AvailabilityZone,HealthStatus]' --output text

step "2. Scale the app tier to ZERO (every EC2 instance is terminated)"
aws autoscaling update-auto-scaling-group --auto-scaling-group-name "$ASG" --min-size 0 --desired-capacity 0
until [[ "$(aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names "$ASG" --query 'length(AutoScalingGroups[0].Instances)')" == "0" ]]; do sleep 15; printf '.'; done
echo; echo "All instances gone. ALB now returns: $(curl -s -o /dev/null -w '%{http_code}' "$URL/health")  (503 expected)"

step "3. Scale back to 2 brand-new instances"
aws autoscaling update-auto-scaling-group --auto-scaling-group-name "$ASG" --min-size 1 --desired-capacity 2
until curl -fsS "$URL/health" >/dev/null 2>&1; do sleep 15; printf '.'; done; echo
echo "New instances:"; aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names "$ASG" --query 'AutoScalingGroups[0].Instances[].[InstanceId,AvailabilityZone,HealthStatus]' --output text

step "4. Verify the data survived"
curl -sS "$URL/api/tasks/$ID"; echo
AFTER="$(curl -sS "$URL/api/tasks/stats")"; echo "Stats after:  $AFTER"
[[ "$BEFORE" == "$AFTER" ]] && echo "PASS  task counts identical before/after full compute replacement" || echo "CHECK counts differ (did something else write in between?)"
curl -sS "$URL/api/tasks?q=$MARK" | grep -q "$MARK" && echo "PASS  marker task '$MARK' still present" || echo "FAIL  marker task missing"
echo "Evidence saved to $LOG"
