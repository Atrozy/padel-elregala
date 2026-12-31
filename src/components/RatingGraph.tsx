import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';

import { TIERS, type Tier } from '@/engine';
import { TIER_COLORS, fonts, useTheme } from '@/theme';

/** Rating after each ranked match, with a dashed line where each tier starts. */
export function RatingGraph({ line, tier }: { line: number[]; tier: Tier }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const height = 170;
  const pad = { left: 8, right: 62, top: 14, bottom: 12 };
  const low = Math.min(...line);
  const high = Math.max(...line);
  // Always show the nearest tier line below and above, so the graph says how far the next tier is.
  const below = [...TIERS].reverse().find((x) => x.from <= low && x.from > 0)?.from ?? low;
  const above = TIERS.find((x) => x.from > high)?.from ?? high;
  const min = Math.floor((Math.min(low, below) - 30) / 50) * 50;
  const max = Math.ceil((Math.max(high, above) + 30) / 50) * 50;
  const x = (i: number) => pad.left + (line.length > 1 ? (i / (line.length - 1)) * (width - pad.left - pad.right) : (width - pad.left - pad.right) / 2);
  const y = (r: number) => pad.top + (1 - (r - min) / (max - min)) * (height - pad.top - pad.bottom);
  const tierLines = TIERS.map((info, i) => ({ ...info, tier: i as Tier })).filter((info) => info.from > min && info.from < max);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }} accessibilityLabel={`Rating graph, now ${line[line.length - 1]}`}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {tierLines.map((info) => (
            <Line key={info.key} x1={pad.left} x2={width - pad.right + 4} y1={y(info.from)} y2={y(info.from)} stroke={TIER_COLORS[info.tier]} strokeWidth={1.5} strokeDasharray="5 5" />
          ))}
          {tierLines.map((info) => (
            <SvgText key={info.key + 't'} x={width - pad.right + 8} y={y(info.from) + 4} fill={t.sub} fontSize={13} fontFamily={fonts.semi}>{info.name}</SvgText>
          ))}
          {line.length > 1 && (
            <Polyline points={line.map((r, i) => `${x(i)},${y(r)}`).join(' ')} fill="none" stroke={t.accent} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
          )}
          <Circle cx={x(line.length - 1)} cy={y(line[line.length - 1])} r={6} fill={TIER_COLORS[tier]} stroke={t.bg} strokeWidth={2} />
        </Svg>
      )}
    </View>
  );
}
