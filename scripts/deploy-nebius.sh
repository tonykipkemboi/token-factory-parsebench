#!/bin/bash
# Deploy only the committed static bundle. Never infer a destination from Git.
set -euo pipefail
cd "$(dirname "$0")/.."
team=tonykipkemboi-1807
project=nebius-parsebench
test "$(vercel whoami)" = "$team" || { echo "Sign in to the Nebius Vercel account first." >&2; exit 1; }
vercel api "/v9/projects/$project" --scope "$team" | python3 -c '
import json,sys
remote=json.load(sys.stdin)
with open(".vercel/project.json") as fh: link=json.load(fh)
if remote["id"]!=link["projectId"] or remote["accountId"]!=link["orgId"] or remote["name"]!="nebius-parsebench":
    sys.exit("Local project link does not match Nebius. Nothing deployed.")
'
if ! git diff --quiet HEAD -- public vercel.json; then
  echo "Commit the verified public bundle before deploying." >&2
  exit 1
fi
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
git archive HEAD -- public vercel.json | tar -xf - -C "$staging"
mkdir "$staging/.vercel"
cp .vercel/project.json "$staging/.vercel/"
cd "$staging"
python3 - <<'PY'
from pathlib import Path
for path in Path('public').rglob('*'):
    if path.is_symlink() or path.name.startswith('.') or path.suffix.lower() in {'.key','.pem','.env'}:
        raise SystemExit('Unexpected file in public bundle')
    if path.suffix.lower()=='.pdf' and path!=Path('public/examples/benefits-inquiries.pdf'):
        raise SystemExit('Unexpected PDF in public bundle')
PY
vercel deploy --yes --prod --scope "$team" --project "$project" --verify-path / --verify-path /nebius.html
