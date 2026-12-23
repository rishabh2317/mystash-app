import { ICON } from '@/src/theme/controls';
import React, {createContext, useContext} from 'react';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';
import { OverflowMenu, type OverflowMenuItem } from '@/components/chrome/OverflowMenu';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeMode } from '@/contexts/ThemeContext';

export const StashCardMenus = createContext(false);

/** Shared, independent media actions; never let a nested tap open card details. */
export function CardMediaActions({ title, onPlay, onRemove, sourceImage }: { title: string; sourceImage?: boolean; onPlay?: () => void; onRemove?: () => void }) {
  const { tokens } = useThemeMode();
  const inStash = useContext(StashCardMenus);
  const items: OverflowMenuItem[] = [];
  const sourceLabel = sourceImage ? 'Source image' : 'Source video';
  if (onPlay) items.push({
    id: 'source', label: inStash ? sourceLabel : `${sourceLabel}, ${title}`,
    icon: sourceImage ? 'image-outline' : 'play-outline', onPress: onPlay,
  });
  if (onRemove) items.push({
    id: 'remove', label: inStash ? 'Remove' : `Remove ${title} from My Stash`, icon: 'trash-outline', destructive: true, onPress: onRemove,
  });
  if (!items.length) return null;
  if (inStash) {
    return <View style={{position:'absolute',top:2,right:2}}>
      <OverflowMenu items={items} accessibilityLabel={`More actions for ${title}`} deferUntilDismiss
        trigger={<View style={{width:32,height:32,borderRadius:tokens.radius.md,alignItems:'center',justifyContent:'center',
          backgroundColor:tokens.color.canvasSoft}}>
          <Ionicons accessible={false} name="ellipsis-horizontal" size={ICON.inline} color={tokens.color.text}/>
        </View>}/>
    </View>;
  }
  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    {items.map(({ id, icon, label, onPress }) => <Pressable key={id} accessibilityRole="button"
        accessibilityLabel={label} hitSlop={hitSlopToMinTarget(32)} onPress={event => { event.stopPropagation(); onPress(); }}
        style={({ pressed }) => ({ position: 'absolute', bottom: tokens.space.xs, [id === 'source' ? 'left' : 'right']: tokens.space.xs,
          width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: tokens.radius.pill,
          borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.immersive.border,
          backgroundColor: tokens.immersive.controlStrong, opacity: pressed ? tokens.motion.pressOpacity : 1 })}>
        <Ionicons accessible={false} name={icon} size={ICON.compact} color={tokens.immersive.icon} />
      </Pressable>)}
  </View>;
}
