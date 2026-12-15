import React from 'react';
import { View } from 'react-native';
import Svg, { Ellipse, G } from 'react-native-svg';

// Coordinates are relative to the card's top-right corner, as in the prototype.
export function CreatorCardRings({ ready = false, color }: { ready?: boolean; color: string }) {
  const rx = ready ? 87 : 72.5;
  const ry = ready ? 83 : 50;
  const cx = ready ? 202 : 227.5;
  const cy = ready ? 20 : 25;
  const bands = ready
    ? [
        [27, 42, 0.06],
        [13, 27, 0.09],
        [0, 13, 0.14],
      ]
    : [
        [9, 19, 0.15],
        [0, 9, 0.23],
      ];
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top: 0, right: 0, width: 240, height: 170 }}
    >
      <Svg width={240} height={170}>
        <G rotation={ready ? 24 : 23} originX={cx} originY={cy} fill="none" stroke={color}>
          {bands.map(([inner, outer, opacity]) => (
            <Ellipse
              key={outer}
              cx={cx}
              cy={cy}
              rx={rx + (inner + outer) / 2}
              ry={ry + (inner + outer) / 2}
              strokeWidth={outer - inner}
              strokeOpacity={opacity}
            />
          ))}
          <Ellipse cx={cx} cy={cy} rx={rx} ry={ry} strokeWidth={1} strokeOpacity={0.42} />
        </G>
      </Svg>
    </View>
  );
}
