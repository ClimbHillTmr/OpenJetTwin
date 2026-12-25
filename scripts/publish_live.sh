#!/usr/bin/env bash
set -euo pipefail

REPO_SLUG="ClimbHillTmr/OpenJetTwin"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$CURRENT_BRANCH" != "main" ]]; then
  echo "❌ 拒绝发布：当前分支为 '${CURRENT_BRANCH}'，必须切换至 'main' 后再执行公开发布。" >&2
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "❌ 拒绝发布：工作区存在未提交或未跟踪改动，请先清理或提交后再发布。" >&2
  exit 1
fi

echo "🔒 [1/6] 执行 Clean-Room 开源边界与 Zero-NDA 脱敏门禁（含提交历史与构建后 dist/ 复检）..."
node scripts/audit_compliance.mjs --check-git
npm test
npm run build
node scripts/audit_compliance.mjs --include-dist

echo "🔑 [2/6] 检查 GitHub CLI 登录状态..."
if ! gh auth status >/dev/null 2>&1; then
  echo "尚未登录 GitHub CLI，正在启动交互登录..."
  gh auth login
fi

echo "📦 [3/6] 检查或创建 GitHub 公开开源仓库 (${REPO_SLUG})..."
if ! gh repo view "$REPO_SLUG" >/dev/null 2>&1; then
  gh repo create "$REPO_SLUG" \
    --public \
    --description "Clean-room open-source Web3D digital twin for piezo inkjet printing: Jetting, Swath Planning & 2D Spectral Orchard Thin-Film Leveling · 压电喷墨三支柱因果物理数字孪生（出墨·打印方案·落点铺展流平）"
  echo "已成功创建远端公开仓库 ${REPO_SLUG}。"
else
  echo "远端仓库 ${REPO_SLUG} 已存在。"
fi

echo "🚀 [4/6] 推送 main 分支并确保 GitHub Pages (GitHub Actions 模式) 已启用..."
git push -u origin main

if ! gh api "repos/${REPO_SLUG}/pages" >/dev/null 2>&1; then
  gh api -X POST "repos/${REPO_SLUG}/pages" -f build_type=workflow >/dev/null
  echo "已通过 API 自动开启 GitHub Pages (GitHub Actions 构建源)。"
  sleep 2
  gh workflow run deploy-pages.yml --repo "$REPO_SLUG" || true
else
  gh api -X PUT "repos/${REPO_SLUG}/pages" -f build_type=workflow >/dev/null || true
fi

echo "🏷️ [5/6] 同步 GitHub 仓库 About 描述、Homepage 与 Topics 标签..."
bash "${REPO_DIR}/scripts/sync_github_metadata.sh"

echo "⏳ [6/6] 追踪 GitHub Actions 构建与上线进度..."
sleep 4
RUN_ID="$(gh run list --repo "$REPO_SLUG" --workflow deploy-pages.yml --limit 1 --json databaseId --jq '.[0].databaseId' || true)"
if [[ -n "${RUN_ID}" && "${RUN_ID}" != "null" ]]; then
  gh run watch "$RUN_ID" --repo "$REPO_SLUG" --exit-status
fi

PAGE_URL="$(gh api "repos/${REPO_SLUG}/pages" --jq '.html_url' 2>/dev/null || echo "https://climbhilltmr.github.io/OpenJetTwin/")"
echo ""
echo "✅ OpenJetTwin 已成功发布并同步元数据！"
echo "🌐 在线交互工作台: ${PAGE_URL}"
