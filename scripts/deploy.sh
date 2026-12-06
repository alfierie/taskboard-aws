#!/usr/bin/env bash
# Usage: REPO_URL=https://github.com/<you>/<repo>.git ./scripts/deploy.sh
source "$(dirname "$0")/common.sh"
: "${REPO_URL:?Set REPO_URL to the public HTTPS URL of your Git repository}"
REPO_BRANCH="${REPO_BRANCH:-main}"

step "Validating template"
aws cloudformation validate-template --template-body "file://$(dirname "$0")/../infra/template.yaml" >/dev/null

step "Deploying stack '$STACK_NAME' in $AWS_REGION (RDS takes ~10-15 minutes)"
aws cloudformation deploy \
  --stack-name "$STACK_NAME" \
  --template-file "$(dirname "$0")/../infra/template.yaml" \
  --parameter-overrides RepoUrl="$REPO_URL" RepoBranch="$REPO_BRANCH" ${EXTRA_PARAMS:-} \
  --tags Project=TaskBoard

step "Stack outputs"
aws cloudformation describe-stacks --stack-name "$STACK_NAME" --query 'Stacks[0].Outputs' --output table

URL="$(app_url)"
step "Waiting for $URL/health (instances install Node and the app on first boot, ~3-5 minutes)"
for i in $(seq 1 60); do
  if curl -fsS "$URL/health" >/dev/null 2>&1; then echo "Healthy!"; curl -s "$URL/health"; echo; break; fi
  sleep 10; printf '.'
done
echo "App URL: $URL"
echo "Get the API key with: ./scripts/get-api-key.sh   (do NOT commit it)"
