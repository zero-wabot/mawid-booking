#!/usr/bin/env bash
# نشر القالب من الصفر لحساب Cloudflare
# الاستخدام: CLOUDFLARE_API_TOKEN=xxx CLOUDFLARE_ACCOUNT_ID=yyy ./deploy.sh
# كود الإدارة: لو مش مدّي ADMIN_KEY، السكربت بيولّد كود جديد خاص بالنشر ده ويطبعه.
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?set CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?set CLOUDFLARE_ACCOUNT_ID}"
DB_NAME="${DB_NAME:-mawid_booking}"
PAGES_PROJECT="${PAGES_PROJECT:-mawid-booking}"

# --- كود الإدارة: قيمة جديدة لكل نشر، ممنوع إعادة استخدام كود نشر تاني ---
GENERATED=0
if [ -z "${ADMIN_KEY:-}" ]; then
  ADMIN_KEY="mawid-$(LC_ALL=C tr -dc 'a-f0-9' < /dev/urandom | head -c 10)"
  GENERATED=1
else
  echo "تحذير: بتستخدم كود إدارة جاهز من البيئة. اتأكد إنه مش مستخدم في نشر تاني — كل عميل لازم كود خاص بيه." >&2
fi
if [ "${#ADMIN_KEY}" -lt 10 ]; then
  echo "كود الإدارة قصير جدًا (${#ADMIN_KEY} حرف). استخدم ١٠ حروف على الأقل." >&2
  exit 1
fi

echo "1/5 قاعدة البيانات"
npx wrangler d1 create "$DB_NAME" || echo "(موجودة بالفعل)"
DB_ID=$(npx wrangler d1 list --json | jq -r --arg n "$DB_NAME" '.[] | select(.name==$n) | .uuid' | head -1)
if [ -z "$DB_ID" ]; then echo "مش لاقي id لقاعدة البيانات $DB_NAME" >&2; exit 1; fi
sed -i "s/^database_id = .*/database_id = \"$DB_ID\"/" wrangler.toml

echo "2/5 الجداول"
npx wrangler d1 execute "$DB_NAME" --remote --file=schema.sql

echo "3/5 الـ Worker + كود الإدارة"
npx wrangler deploy
printf '%s' "$ADMIN_KEY" | npx wrangler secret put ADMIN_KEY

echo "4/5 الصفحات"
npx wrangler pages project create "$PAGES_PROJECT" --production-branch=main 2>/dev/null || true
npx wrangler pages deploy public --project-name="$PAGES_PROJECT" --branch=main --commit-dirty=true

echo "5/5 خلص — افتح https://$PAGES_PROJECT.pages.dev"
echo "متنساش تحط رابط الـ Worker في public/site-config.js وتنشر الصفحات تاني."
if [ "$GENERATED" = "1" ]; then
  echo ""
  echo "كود لوحة الحجوزات للنشر ده (مش متخزن في أي ملف — سجّله الآن):"
  echo "  ADMIN_KEY=$ADMIN_KEY"
fi
