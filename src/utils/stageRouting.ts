export type ActiveStage = 'story' | 'jetting' | 'plan' | 'leveling' | 'overview';

/**
 * Resolves the active UI stage from `window.location.hash`.
 * Visiting `/` or `index.html` with no explicit stage or recipe hash opens
 * the 2.5D Parallax Physics Story (`'story'`) as the primary entry experience,
 * while preserving `#stage=...`, `#pillar=...`, and `&r=...` deep links.
 */
export function parseStageFromHash(hash: string): ActiveStage {
  const clean = hash.replace(/^#/, '').trim();
  if (!clean) {
    return 'story';
  }
  const params = new URLSearchParams(clean);
  const stage = params.get('stage');
  if (
    stage === 'story' ||
    stage === 'jetting' ||
    stage === 'plan' ||
    stage === 'leveling' ||
    stage === 'overview'
  ) {
    return stage;
  }
  const pillar = params.get('pillar');
  if (pillar === '0' || pillar === 'story') return 'story';
  if (pillar === '1') return 'jetting';
  if (pillar === '2') return 'plan';
  if (pillar === '3') return 'leveling';
  if (pillar === 'overview') return 'overview';
  if (params.get('r')) return 'jetting';
  return 'story';
}
