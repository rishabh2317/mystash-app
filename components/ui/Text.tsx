import React from 'react';
import { Text as NativeText, type TextProps } from 'react-native';
import { interTextStyle } from '@/src/theme/interTextStyle';

export function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={interTextStyle(style)} />;
}
