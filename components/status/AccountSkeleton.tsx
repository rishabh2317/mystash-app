import React from 'react';
import { View } from 'react-native';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { BUTTON } from '@/src/theme/controls';
import { SkeletonBlock } from './SkeletonBlock';

/** No profile or session data is needed while restoring account access. */
export function AccountSkeleton({label, form = false}: {label: string; form?: boolean}) {
  const {space, radius, color, lineHeight} = useThemeTokens();
  return (
    <View accessible accessibilityLabel={label} accessibilityState={{busy: true}}
      style={{flex: 1, backgroundColor: color.canvasSoft, overflow: 'hidden'}}>
      <View style={{width: '100%', maxWidth: 520, alignSelf: 'center', padding: space.screenGutter, gap: space.md}}>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: space.sm}}>
          {!form && <SkeletonBlock height={64} width={64} radius={radius.feature} />}
          <View style={{flex: 1, gap: space.xs}}>
            <SkeletonBlock height={lineHeight.title} width="55%" />
            <SkeletonBlock height={lineHeight.caption} width="78%" />
          </View>
        </View>
        {[0,1,2].map(row => <SkeletonBlock key={row} height={form ? BUTTON.primary : 64}
          radius={form ? radius.input : radius.card} />)}
      </View>
    </View>
  );
}
