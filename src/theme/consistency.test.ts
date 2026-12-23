import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BRAND_ART, CHROME, MEDIA } from './palettes';
import { getThemeTokens, IMMERSIVE_TOKENS, PRIMARY_ACTION_COLORS } from './tokens';

function luminance(hex: string) {
  assert.match(hex, /^#[0-9a-f]{6}$/i, 'Expected an opaque colour');
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function readable(ink: string, surface: string) {
  const a = luminance(ink), b = luminance(surface);
  const ratio = (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
  assert.ok(ratio >= 4.5, `${ink} on ${surface} has contrast ${ratio.toFixed(2)}`);
}

for (const mode of ['titanium','nebula'] as const) {
  test(`${mode} labels, notices and action colours have readable contrast`, () => {
    const { color } = getThemeTokens(mode);
    const chrome = CHROME[mode];
    const action = PRIMARY_ACTION_COLORS[mode];
    for (const ink of [color.text, color.textMuted, color.primary, color.danger, color.successText]) {
      readable(ink, color.canvas);
    }
    readable(color.text, chrome.toast);
    readable(color.text, chrome.notice.surface);
    readable(color.textMuted, chrome.notice.surface);
    readable(color.textOnAccent, color.accent);
    readable(color.successOn, color.successFill);
    readable(color.dangerOn, color.dangerFill);
    readable(action.ink, action.tint);
    readable(action.onFill, action.fill);
    readable(action.ink, chrome.count);
    for (const [surface, ink] of Object.values(chrome.verification)) readable(ink, surface);
  });
}

test('media messages and merchant monograms remain readable independently of the app theme', () => {
  for (const stop of MEDIA.reel) readable(IMMERSIVE_TOKENS.text, stop);
  for (const [surface, ink] of BRAND_ART.monograms) readable(ink, surface);
});

test('mobile screens and components source colour and type scales from shared tokens', () => {
  for (const root of ['app','components']) {
    const dir = join(__dirname, '../..', root);
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.tsx')) continue;
      const source = readFileSync(join(dir, file), 'utf8');
      assert.doesNotMatch(source, /['"](?:#[\da-f]{3,8}['"]|rgba?\(|black['"]|white['"])/i, file);
      assert.doesNotMatch(source, /\b(?:fontSize|lineHeight):\s*\d+\b|\bfontWeight:\s*['"](?:\d00|bold)['"]/, file);
    }
  }
});
