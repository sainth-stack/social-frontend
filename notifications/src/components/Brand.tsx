import { useId } from 'react';
import { Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme/tokens';

/** Four-point AI spark; a larger `fullness` gives plumper sides, which small icons need to stay legible. */
function starPath(cx: number, cy: number, s: number, fullness = 0.22): string {
  const a = s * fullness;
  const b = a * (fullness > 0.3 ? 0.5 : 0.35);
  return `M ${cx} ${cy - s} C ${cx + b} ${cy - a} ${cx + a} ${cy - b} ${cx + s} ${cy} C ${cx + a} ${cy + b} ${cx + b} ${cy + a} ${cx} ${cy + s} C ${cx - b} ${cy + a} ${cx - a} ${cy + b} ${cx - s} ${cy} C ${cx - a} ${cy - b} ${cx - b} ${cy - a} ${cx} ${cy - s} Z`;
}

// Same geometry as the launcher and splash images in assets/images.
const RING_PATH = 'M 753.4 492 A 258 258 0 1 1 433.6 259.7';
const CHECK_PATH = 'M 384 512 L 472 600 L 630 440';
const SPARK_PATH = starPath(704.4, 335.2, 122);

/** The app icon: a progress ring closing around a check-in, with the AI spark in its gap. */
export function BrandMark({ size = 64 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Defs>
        <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#6E83FF" />
          <Stop offset="0.55" stopColor="#3D5AFE" />
          <Stop offset="1" stopColor="#2A2FCF" />
        </LinearGradient>
        <RadialGradient id={`s${id}`} cx="0.2" cy="0.1" r="0.9">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.28" />
          <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect width="1024" height="1024" rx="230" fill={`url(#g${id})`} />
      <Rect width="1024" height="1024" rx="230" fill={`url(#s${id})`} />
      <Path d={RING_PATH} fill="none" stroke="#FFFFFF" strokeWidth={88} strokeLinecap="round" />
      <Path d={CHECK_PATH} fill="none" stroke="#FFFFFF" strokeWidth={88} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={SPARK_PATH} fill="#FFFFFF" />
    </Svg>
  );
}

/** Logo lockup: mark plus "Dayflow AI" wordmark. */
export function BrandLockup({ size = 40 }: { size?: number }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <BrandMark size={size} />
      <Text className="text-xl font-bold tracking-tight text-ink dark:text-white">
        Dayflow <Text className="text-accent dark:text-accent-dark">AI</Text>
      </Text>
    </View>
  );
}

const AI_SPARK = starPath(12, 12, 9.3, 0.24);
const AI_BADGE_SPARK = starPath(20, 20, 10.4, 0.24);

/** The AI icon: one four-point spark with softened tips. Defaults to the accent colour; pass `color` to match text. */
export function AiSpark({ size = 20, color }: { size?: number; color?: string }) {
  const theme = useTheme();
  const fill = color ?? theme.accent;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={AI_SPARK} fill={fill} stroke={fill} strokeWidth={1.4} strokeLinejoin="round" />
    </Svg>
  );
}

/** AI badge: the spark in white on the app icon's indigo tile, for AI card headers, the assistant and the Ask AI tab. */
export function AiBadge({ size = 36 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Defs>
        <LinearGradient id={`b${id}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#6E83FF" />
          <Stop offset="0.55" stopColor="#3D5AFE" />
          <Stop offset="1" stopColor="#2A2FCF" />
        </LinearGradient>
      </Defs>
      <Rect width="40" height="40" rx="9.2" fill={`url(#b${id})`} />
      <Path d={AI_BADGE_SPARK} fill="#FFFFFF" stroke="#FFFFFF" strokeWidth={1.6} strokeLinejoin="round" />
    </Svg>
  );
}
