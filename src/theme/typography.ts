import type { TextStyle } from 'react-native';

import type { ThemeTokens } from '@/src/theme/tokens';

// Shared by collapsible headers so their measured row and text always agree.
export function screenTitleStyle(tokens: ThemeTokens, width: number) {
  const fontSize = Math.max(24, Math.min(28, Math.round(width / 15)));
  return { fontSize, lineHeight: fontSize + 6, fontFamily: tokens.fontFamily.semibold,
    color: tokens.color.text, letterSpacing: -0.5 };
}

export type TypeRole =
  | 'badge'
  | 'detailTitle'
  | 'buttonLabel'
  | 'displayTitle'
  | 'emptyTitle'
  | 'caption'
  | 'chromeTitle'
  | 'sectionTitle'
  | 'featuredTitle'
  | 'cardTitle'
  | 'gridCardTitle'
  | 'cardTitleLarge'
  | 'tileTitle'
  | 'tileMeta'
  | 'tilePrice'
  | 'body'
  | 'bodyMuted'
  | 'identityBrand'
  | 'identityTitle'
  | 'offerMerchant'
  | 'offerPrice'
  | 'offerMeta'
  | 'cta'
  | 'link';

export function typeStyle(tokens: ThemeTokens, role: TypeRole): TextStyle {
  switch (role) {
    case 'badge':
      return { fontSize: tokens.fontSize.micro, lineHeight: tokens.lineHeight.micro,
        fontFamily: tokens.fontFamily.semibold, color: tokens.color.text };
    case 'detailTitle':
      return { fontSize: tokens.fontSize.detail, lineHeight: tokens.lineHeight.detail,
        fontFamily: tokens.fontFamily.semibold, color: tokens.color.text };
    case 'buttonLabel':
      return { fontSize: tokens.fontSize.bodyStrong, lineHeight: tokens.lineHeight.supporting,
        fontFamily: tokens.fontFamily.semibold, color: tokens.color.primary };
    case 'displayTitle':
      return { fontSize: 38, lineHeight: 41, fontFamily: tokens.fontFamily.bold,
        color: tokens.color.text, letterSpacing: -1.1 };
    case 'emptyTitle':
      return { fontSize: 28, lineHeight: 34, fontFamily: tokens.fontFamily.bold,
        color: tokens.color.text, letterSpacing: -0.6 };
    case 'caption':
      return { fontSize: tokens.fontSize.caption, lineHeight: tokens.lineHeight.caption,
        fontFamily: tokens.fontFamily.regular, color: tokens.color.textMuted };
    case 'chromeTitle':
      return {
        fontSize: tokens.fontSize.title,
        lineHeight: tokens.lineHeight.title,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.text,
      };
    case 'featuredTitle':
      return {
        fontSize: tokens.fontSize.display,
        lineHeight: tokens.lineHeight.display,
        fontFamily: tokens.fontFamily.bold,
        color: tokens.color.text,
        letterSpacing: -0.4,
      };
    case 'sectionTitle':
      return {
        fontSize: tokens.fontSize.section,
        lineHeight: tokens.lineHeight.section,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.text,
        letterSpacing: -0.2,
      };
    case 'gridCardTitle':
    case 'cardTitle':
      return { fontSize: tokens.fontSize.label, lineHeight: tokens.lineHeight.label, fontFamily: tokens.fontFamily.medium, color: tokens.color.text };
    case 'cardTitleLarge':
      return { fontSize: tokens.fontSize.supporting, lineHeight: tokens.lineHeight.supporting,
        fontFamily: tokens.fontFamily.medium, color: tokens.color.text };
    case 'tileTitle':
      return {
        fontSize: tokens.fontSize.caption,
        lineHeight: tokens.lineHeight.caption,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.text,
      };
    case 'tileMeta':
      return {
        fontSize: tokens.fontSize.metadata,
        lineHeight: tokens.lineHeight.metadata,
        fontFamily: tokens.fontFamily.regular,
        color: tokens.color.textMuted,
      };
    case 'tilePrice':
      return {
        fontSize: tokens.fontSize.bodyStrong,
        lineHeight: tokens.lineHeight.supporting,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.primary,
      };
    case 'body':
      return {
        fontSize: tokens.fontSize.body,
        lineHeight: tokens.lineHeight.body,
        fontFamily: tokens.fontFamily.regular,
        color: tokens.color.text,
      };
    case 'bodyMuted':
      return {
        fontSize: tokens.fontSize.supporting,
        lineHeight: tokens.lineHeight.supporting,
        fontFamily: tokens.fontFamily.regular,
        color: tokens.color.textMuted,
      };
    case 'identityBrand':
      return {
        fontSize: tokens.fontSize.micro,
        lineHeight: tokens.lineHeight.micro,
        fontFamily: tokens.fontFamily.regular,
        color: tokens.color.textMuted,
        letterSpacing: 0.4,
        textTransform: 'uppercase',
      };
    case 'identityTitle':
      return {
        fontSize: tokens.fontSize.title,
        lineHeight: tokens.lineHeight.title,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.text,
      };
    case 'offerMerchant':
      return {
        fontSize: tokens.fontSize.body,
        lineHeight: tokens.lineHeight.body,
        fontFamily: tokens.fontFamily.regular,
        color: tokens.color.text,
      };
    case 'offerPrice':
      return {
        fontSize: tokens.fontSize.bodyStrong,
        lineHeight: tokens.lineHeight.supporting,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.text,
      };
    case 'offerMeta':
      return {
        fontSize: tokens.fontSize.metadata,
        lineHeight: tokens.lineHeight.metadata,
        fontFamily: tokens.fontFamily.regular,
        color: tokens.color.textMuted,
      };
    case 'cta':
      return {
        fontSize: tokens.fontSize.label,
        lineHeight: tokens.lineHeight.label,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.primary,
      };
    case 'link':
      return {
        fontSize: tokens.fontSize.caption,
        lineHeight: tokens.lineHeight.caption,
        fontFamily: tokens.fontFamily.semibold,
        color: tokens.color.primary,
      };
    default:
      return {
        fontSize: tokens.fontSize.body,
        lineHeight: tokens.lineHeight.body,
        fontFamily: tokens.fontFamily.regular,
        color: tokens.color.text,
      };
  }
}
