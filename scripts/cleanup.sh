#!/usr/bin/env bash
# Deletes every billable resource created by the stack.
source "$(dirname "$0")/common.sh"
BUCKET="$(output AttachmentsBucketName 2>/dev/null || true)"

if [[ -n "$BUCKET" && "$BUCKET" != "None" ]]; then
  step "Emptying versioned bucket $BUCKET (all versions + delete markers)"
  for kind in Versions DeleteMarkers; do
    while true; do
      batch="$(aws s3api list-object-versions --bucket "$BUCKET" --no-paginate --max-keys 500 \
        --query "{Objects: $kind[].{Key:Key,VersionId:VersionId}}" --output json)"
      [[ "$batch" == *'"Key"'* ]] || break
      aws s3api delete-objects --bucket "$BUCKET" --delete "$batch" >/dev/null
    done
  done
  echo "Bucket emptied."
fi

step "Deleting stack $STACK_NAME"
aws cloudformation delete-stack --stack-name "$STACK_NAME"
aws cloudformation wait stack-delete-complete --stack-name "$STACK_NAME"
echo "Stack deleted."

step "Leftover check (should all be empty)"
aws rds describe-db-snapshots --snapshot-type manual --query "DBSnapshots[?starts_with(DBSnapshotIdentifier,'$STACK_NAME')].DBSnapshotIdentifier" --output text
aws ec2 describe-instances --filters "Name=tag:Project,Values=TaskBoard" "Name=instance-state-name,Values=running,pending" --query 'Reservations[].Instances[].InstanceId' --output text
aws secretsmanager list-secrets --query "SecretList[?starts_with(Name,'$STACK_NAME/')].Name" --output text
echo "If secrets are listed above they are scheduled for deletion (7-30 day window) and cost nothing meaningful;"
echo "force-delete with: aws secretsmanager delete-secret --secret-id <name> --force-delete-without-recovery"
echo "Delete any manual RDS snapshots listed above with: aws rds delete-db-snapshot --db-snapshot-identifier <id>"
