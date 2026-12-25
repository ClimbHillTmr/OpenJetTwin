/**
 * Pure HTML escaping & standalone report sanitization helpers for ResearchVisualsStudio.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSvgDataUri(uri: string): string {
  if (!uri.startsWith('data:image/svg+xml;base64,')) {
    return '';
  }
  return escapeHtml(uri);
}
