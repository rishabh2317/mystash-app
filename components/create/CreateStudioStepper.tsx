import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { CREATE_COPY } from '@/src/ui/createCopy';
import {
  STUDIO_STEPS,
  STUDIO_STEP_COPY,
  studioStepUnlocked,
  studioStepVisual,
  type StudioProgressContext,
  type StudioStepId,
} from '@/src/ui/createStudioFlow';

type Props = {
  active: StudioStepId;
  progress: StudioProgressContext;
  onPressStep: (step: StudioStepId) => void;
};

/** Compact progress rail — not a segmented control. */
export function CreateStudioStepper({ active, progress, onPressStep }: Props) {
  const { tokens } = useThemeMode();

  const {compact, stack} = responsiveLayout(useWindowDimensions());
  const brand = PRIMARY_ACTION_COLORS[tokens.mode];
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={CREATE_COPY.studioHeadline}
      style={[
        styles.wrap,
        {
          backgroundColor: tokens.color.canvas,
          borderBottomColor: tokens.color.divider,

          paddingHorizontal: tokens.space.md,
          paddingTop: tokens.space.sm,
          paddingBottom: tokens.space.sm,
        },
      ]}
    >
      <View style={styles.row}>
        {STUDIO_STEPS.map((id, index) => {
          const visual = studioStepVisual(id, active, progress);
          const unlocked = studioStepUnlocked(id, progress);
          const copy = STUDIO_STEP_COPY[id];
          const isCurrent = visual === 'current';
          const isComplete = visual === 'completed';
          const color = isCurrent ? brand.ink : tokens.color.textMuted;

          return (
            <Pressable
              key={id}
              onPress={() => {
                if (unlocked) onPressStep(id);
              }}
              disabled={!unlocked}
              accessibilityRole="tab"
              accessibilityState={{ selected: isCurrent, disabled: !unlocked }}
              accessibilityHint={
                unlocked ? undefined : progress.hasProducts ? 'Add a video first' : 'Add a product first'
              }
              accessibilityLabel={`${copy.index} ${copy.label}`}
              style={({ pressed }) => [
                styles.step,
                {
                  flexDirection: stack ? 'column' : 'row',
                  paddingVertical: stack ? tokens.space.xs : 0,
                  gap: compact ? tokens.space.xxs : tokens.space.xs,
                  borderRadius: tokens.radius.md,
                  backgroundColor: isCurrent ? brand.tint : 'transparent',
                  opacity: pressed ? tokens.motion.pressOpacity : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.badge,
                  {
                    borderRadius: tokens.radius.sm,
                    backgroundColor: isCurrent ? tokens.color.primaryFill : tokens.color.surfaceSubtle,
                  },
                ]}
              >
                {isComplete ? (
                  <Ionicons name="checkmark" size={ICON.compact} color={tokens.color.success} />
                ) : !unlocked ? (
                  <Ionicons name="lock-closed-outline" size={ICON.metadata} color={color} />
                ) : (
                  <Text
                    style={[
                      typeStyle(tokens, 'tileTitle'),
                      { color: isCurrent ? tokens.color.onPrimary : tokens.color.textMuted },
                    ]}
                  >
                    {index + 1}
                  </Text>
                )}
              </View>
              <Text
                style={[
                  typeStyle(tokens, isCurrent ? 'tileTitle' : 'tileMeta'),
                  {
                    color,
                    fontSize: tokens.fontSize.caption,
                    lineHeight: tokens.lineHeight.caption,
                    textAlign: 'center', flexShrink: 1,
                  },
                ]}
              >
                {copy.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    flex: 1,
    justifyContent: 'center',
  },
  badge: { minWidth: 21, minHeight: 21, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
