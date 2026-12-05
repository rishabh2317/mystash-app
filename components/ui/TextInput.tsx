import React, { forwardRef } from 'react';
import { TextInput as NativeTextInput, type TextInputProps } from 'react-native';
import { interTextStyle } from '@/src/theme/interTextStyle';

export const TextInput = forwardRef<NativeTextInput, TextInputProps>(function TextInput({ style, ...props }, ref) {
  return <NativeTextInput {...props} ref={ref} style={interTextStyle(style)} />;
});
