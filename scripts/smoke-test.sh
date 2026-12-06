#!/usr/bin/env bash
# Functionality test: exercises every API endpoint through the ALB and saves the log as evidence.
source "$(dirname "$0")/common.sh"
URL="${URL:-$(app_url)}"; KEY="$(api_key)"
LOG="$EVIDENCE_DIR/01-functionality-$(date +%Y%m%d-%H%M%S).txt"
exec > >(tee "$LOG") 2>&1
call() { echo "\$ curl -X $1 $2"; curl -sS -w '\n-> HTTP %{http_code}\n' "${@:3}" -X "$1" "$URL$2"; echo; }
H=(-H "Content-Type: application/json" -H "x-api-key: $KEY")
echo "Run at $(date -u +%FT%TZ) against $URL"

step "GET /health";              call GET /health
step "GET /api/info";            call GET /api/info
step "POST /api/tasks (create)"
RESP="$(curl -sS "${H[@]}" -X POST "$URL/api/tasks" -d '{"title":"Prepare demo video","description":"Record 3-5 min walkthrough","priority":"high","due_date":"2026-12-20"}')"
echo "$RESP"; ID="$(echo "$RESP" | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')"
echo "Created task id=$ID"
step "GET /api/tasks (list)";            call GET /api/tasks
step "GET /api/tasks?status=todo&q=demo"; call GET "/api/tasks?status=todo&q=demo"
step "GET /api/tasks/$ID";               call GET "/api/tasks/$ID"
step "PUT /api/tasks/$ID (status=in_progress)"; call PUT "/api/tasks/$ID" "${H[@]}" -d '{"status":"in_progress"}'
step "POST /api/tasks/$ID/attachment (upload to S3)"
echo "TaskBoard evidence file $(date)" > /tmp/evidence.txt
curl -sS -w '\n-> HTTP %{http_code}\n' -H "x-api-key: $KEY" -F "file=@/tmp/evidence.txt" "$URL/api/tasks/$ID/attachment"
step "GET /api/tasks/$ID/attachment (pre-signed URL)"; call GET "/api/tasks/$ID/attachment"
SIGNED="$(curl -sS "$URL/api/tasks/$ID/attachment" | python3 -c 'import sys,json;print(json.load(sys.stdin)["url"])')"
echo "Downloading via pre-signed URL:"; curl -sS "$SIGNED"; echo
step "GET /api/tasks/stats";             call GET /api/tasks/stats
step "Load balancing: 6 x /api/info (look for different instance_id / AZ)"
for i in 1 2 3 4 5 6; do curl -sS "$URL/api/info" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d["instance_id"], d["availability_zone"])'; done
step "Create a scratch task and DELETE it"
TMP="$(curl -sS "${H[@]}" -X POST "$URL/api/tasks" -d '{"title":"temporary"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["id"])')"
call DELETE "/api/tasks/$TMP" -H "x-api-key: $KEY"
call GET "/api/tasks/$TMP"
echo "Task $ID is kept for the persistence test. Evidence saved to $LOG"
