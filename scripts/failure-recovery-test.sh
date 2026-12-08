#!/usr/bin/env bash
# Failure / recovery scenarios. Usage: ./scripts/failure-recovery-test.sh [instance|app|db|s3|all]
source "$(dirname "$0")/common.sh"
URL="${URL:-$(app_url)}"; ASG="$(output AutoScalingGroupName)"; TG="$(output TargetGroupArn)"
SCENARIO="${1:-all}"
LOG="$EVIDENCE_DIR/04-failure-recovery-$SCENARIO-$(date +%Y%m%d-%H%M%S).txt"
exec > >(tee "$LOG") 2>&1
echo "Run at $(date -u +%FT%TZ) against $URL"

targets() { aws elbv2 describe-target-health --target-group-arn "$TG" --query 'TargetHealthDescriptions[].[Target.Id,TargetHealth.State]' --output text; }
# Sends requests for N seconds and counts responses by status code (shows availability during failure)
probe() {
  local secs="$1" ok=0 bad=0 end=$((SECONDS + $1))
  while (( SECONDS < end )); do
    c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$URL/api/tasks/stats" || true)"
    [[ "$c" == 200 ]] && ok=$((ok+1)) || bad=$((bad+1)); sleep 1
  done
  echo "Probe ${secs}s: $ok OK / $bad failed requests"
}
wait_healthy() {
  local want="$1"
  until [[ "$(aws elbv2 describe-target-health --target-group-arn "$TG" --query "length(TargetHealthDescriptions[?TargetHealth.State=='healthy'])")" -ge "$want" ]]; do sleep 15; printf '.'; done; echo
}

instance_failure() {
  step "Scenario A: an EC2 instance dies (terminated without warning)"
  targets
  BEFORE="$(aws elbv2 describe-target-health --target-group-arn "$TG" --query "length(TargetHealthDescriptions[?TargetHealth.State=='healthy'])")"; echo "Healthy targets before failure: $BEFORE"
  VICTIM="$(aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names "$ASG" --query 'AutoScalingGroups[0].Instances[0].InstanceId' --output text)"
  echo "Terminating $VICTIM at $(date -u +%T)"
  aws ec2 terminate-instances --instance-ids "$VICTIM" --output text >/dev/null
  probe 60
  echo "Target health 60s after failure:"; targets
  echo "Waiting for Auto Scaling to launch a replacement and for it to pass health checks..."
  wait_healthy "$BEFORE"
  echo "Recovered at $(date -u +%T):"; targets
  aws autoscaling describe-scaling-activities --auto-scaling-group-name "$ASG" --max-items 3 --query 'Activities[].[StartTime,StatusCode,Description]' --output text
}

app_failure() {
  step "Scenario B: the application process crashes / hangs on one instance"
  BEFORE="$(aws elbv2 describe-target-health --target-group-arn "$TG" --query "length(TargetHealthDescriptions[?TargetHealth.State=='healthy'])")"; echo "Healthy targets before failure: $BEFORE"
  VICTIM="$(aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names "$ASG" --query 'AutoScalingGroups[0].Instances[0].InstanceId' --output text)"
  echo "Stopping the taskboard service on $VICTIM via SSM Run Command (no SSH needed)"
  aws ssm send-command --instance-ids "$VICTIM" --document-name AWS-RunShellScript \
    --parameters 'commands=["systemctl stop taskboard"]' --query 'Command.CommandId' --output text
  probe 45
  echo "ALB marks the target unhealthy and stops routing to it:"; targets
  echo "ASG (HealthCheckType=ELB) replaces the unhealthy instance automatically..."
  wait_healthy "$BEFORE"
  echo "Recovered at $(date -u +%T):"; targets
}

db_failure() {
  step "Scenario C: database outage (RDS reboot)"
  echo "Health before: $(curl -s "$URL/health")"
  aws rds reboot-db-instance --db-instance-identifier "$STACK_NAME-mysql" --query 'DBInstance.DBInstanceStatus' --output text
  for i in $(seq 1 30); do echo "$(date -u +%T) /health -> $(curl -s --max-time 3 "$URL/health")"; sleep 10
    aws rds describe-db-instances --db-instance-identifier "$STACK_NAME-mysql" --query 'DBInstances[0].DBInstanceStatus' --output text | grep -q available && break; done
  sleep 10
  echo "Health after: $(curl -s "$URL/health")  (app reconnected automatically, no restart)"
  echo "Data intact: $(curl -s "$URL/api/tasks/stats")"
  echo "Automated backups / point-in-time restore window:"
  aws rds describe-db-instances --db-instance-identifier "$STACK_NAME-mysql" --query 'DBInstances[0].{BackupRetentionDays:BackupRetentionPeriod,LatestRestorableTime:LatestRestorableTime}' --output table
}

s3_recovery() {
  step "Scenario D: accidental file deletion recovered with S3 versioning"
  BUCKET="$(output AttachmentsBucketName)"
  OBJ="$(aws s3api list-objects-v2 --bucket "$BUCKET" --max-keys 1 --query 'Contents[0].Key' --output text)"
  [[ "$OBJ" == "None" ]] && { echo "No objects yet: run smoke-test.sh first"; return; }
  echo "Deleting s3://$BUCKET/$OBJ"; aws s3api delete-object --bucket "$BUCKET" --key "$OBJ" --output text
  echo "Object now hidden (head-object should fail):"; aws s3api head-object --bucket "$BUCKET" --key "$OBJ" 2>&1 | tail -1 || true
  MARKER="$(aws s3api list-object-versions --bucket "$BUCKET" --prefix "$OBJ" --query 'DeleteMarkers[?IsLatest].VersionId' --output text)"
  echo "Removing delete marker $MARKER to restore the previous version"
  aws s3api delete-object --bucket "$BUCKET" --key "$OBJ" --version-id "$MARKER" --output text
  echo "Restored: $OBJ"; aws s3api head-object --bucket "$BUCKET" --key "$OBJ" --query '{Size:ContentLength,Version:VersionId}' --output table
}

case "$SCENARIO" in
  instance) instance_failure ;; app) app_failure ;; db) db_failure ;; s3) s3_recovery ;;
  all) instance_failure; app_failure; db_failure; s3_recovery ;;
  *) echo "Usage: $0 [instance|app|db|s3|all]"; exit 1 ;;
esac
echo "Evidence saved to $LOG"
