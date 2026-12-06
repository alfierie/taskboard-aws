#!/usr/bin/env bash
# Shared helpers. Run these scripts from the AWS Learner Lab terminal or AWS CloudShell
# (credentials come from the lab session; nothing is stored in this repo).
set -euo pipefail
STACK_NAME="${STACK_NAME:-taskboard}"
export AWS_REGION="${AWS_REGION:-us-east-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"

output() {
  aws cloudformation describe-stacks --stack-name "$STACK_NAME" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
app_url() { output AppUrl; }
api_key() {
  aws secretsmanager get-secret-value --secret-id "$(output ApiKeySecretArn)" \
    --query SecretString --output text | python3 -c 'import sys,json;print(json.load(sys.stdin)["apiKey"])'
}
EVIDENCE_DIR="${EVIDENCE_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/docs/evidence}"
mkdir -p "$EVIDENCE_DIR"
step() { printf '\n\033[1;34m=== %s ===\033[0m\n' "$*"; }
