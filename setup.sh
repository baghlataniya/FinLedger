#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] || cp .env.example .env
if ! grep -q '^JWT_SECRET=' .env || grep -q '^JWT_SECRET=replace-' .env; then
  node -e 'const fs=require("fs"),c=require("crypto");fs.writeFileSync(".env",fs.readFileSync(".env","utf8").replace(/^JWT_SECRET=.*\n?/m,"").trimEnd()+"\nJWT_SECRET="+c.randomBytes(32).toString("hex")+"\n")'
fi
npm ci
(cd frontend && npm ci)
docker compose up -d
until docker compose exec -T db pg_isready -U finledger -d finledger >/dev/null 2>&1; do sleep 2; done
until docker compose exec -T broker rpk cluster info >/dev/null 2>&1; do sleep 2; done
docker compose exec -T broker rpk topic list | grep -q "^finledger-events " || docker compose exec -T broker rpk topic create finledger-events
npm run migrate
npm test
