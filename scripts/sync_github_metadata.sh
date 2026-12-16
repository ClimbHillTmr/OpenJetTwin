#!/usr/bin/env bash
set -euo pipefail

REPO_SLUG="ClimbHillTmr/OpenJetTwin"
DESCRIPTION="Clean-room open-source 60 FPS seven-domain Web3D digital twin for piezo inkjet printheads, substrate wetting & motion stages · 压电喷墨与机台七域物理数字孪生"

HOMEPAGE="$(gh api "repos/${REPO_SLUG}/pages" --jq '.html_url' 2>/dev/null || echo "https://climbhilltmr.github.io/OpenJetTwin/")"

echo "📝 正在同步 GitHub 仓库 About 描述、Homepage 在线链接与学术检索 Topics..."
gh repo edit "$REPO_SLUG" \
  --description "$DESCRIPTION" \
  --homepage "$HOMEPAGE" \
  --add-topic "inkjet-printing" \
  --add-topic "digital-twin" \
  --add-topic "piezoelectric" \
  --add-topic "microfluidics" \
  --add-topic "web3d" \
  --add-topic "threejs" \
  --add-topic "droplet-dynamics" \
  --add-topic "nanoimprint-lithography" \
  --add-topic "planarization" \
  --add-topic "computational-physics" \
  --add-topic "scientific-visualization" \
  --add-topic "typescript"

echo "✅ GitHub 仓库元数据已更新完成！"
gh repo view "$REPO_SLUG" --json nameWithOwner,description,homepageUrl,repositoryTopics
