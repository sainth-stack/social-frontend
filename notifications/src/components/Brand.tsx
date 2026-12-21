import { useId } from 'react';
import { Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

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

const AI_MAIN = starPath(10, 13.6, 9.4, 0.34);
const AI_SMALL = starPath(19.2, 4.8, 3.9, 0.34);

/** The AI icon used wherever AI acts: one large spark with a small companion spark. Without `color` it uses the
 * brand gradient, for labels that name an AI feature. */
export function AiSpark({ size = 20, color }: { size?: number; color?: string }) {
  const id = useId().replace(/:/g, '');
  const fill = color ?? `url(#a${id})`;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {color ? null : (
        <Defs>
          <LinearGradient id={`a${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#8B5CF6" />
            <Stop offset="0.5" stopColor="#3D5AFE" />
            <Stop offset="1" stopColor="#06B6D4" />
          </LinearGradient>
        </Defs>
      )}
      <Path d={AI_MAIN} fill={fill} />
      <Path d={AI_SMALL} fill={fill} />
    </Svg>
  );
}

/** AI feature badge: the spark in white on the brand gradient, for AI card headers and the assistant avatar. */
export function AiBadge({ size = 36 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Defs>
        <LinearGradient id={`b${id}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#8B5CF6" />
          <Stop offset="0.5" stopColor="#3D5AFE" />
          <Stop offset="1" stopColor="#06B6D4" />
        </LinearGradient>
        <RadialGradient id={`h${id}`} cx="0.25" cy="0.15" r="0.85">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.35" />
          <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect width="40" height="40" rx="12" fill={`url(#b${id})`} />
      <Rect width="40" height="40" rx="12" fill={`url(#h${id})`} />
      <Path d={starPath(17.2, 22, 10.2, 0.34)} fill="#FFFFFF" />
      <Path d={starPath(27.6, 11.6, 4.3, 0.34)} fill="#FFFFFF" fillOpacity={0.9} />
    </Svg>
  );
}

/** Assistant icon: a speech bubble with the brand spark inside. */
export function AssistantGlyph({ size = 24, color, sparkle }: { size?: number; color: string; sparkle: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 3.25c4.97 0 8.75 3.45 8.75 7.9s-3.78 7.9-8.75 7.9c-1.06 0-2.08-.16-3.02-.46L4.6 20.4c-.5.2-.98-.3-.8-.8l1.22-3.38C3.97 14.8 3.25 13.06 3.25 11.15c0-4.45 3.78-7.9 8.75-7.9Z"
        fill="none"
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
      <Path d={starPath(12, 11.15, 4.8, 0.34)} fill={sparkle} />
    </Svg>
  );
}
