import { useColorScheme } from 'react-native';
import colors from './colors.json';

export const palette = { brand: colors.accent.DEFAULT, brandDark: colors.accent.dark, muted: colors.ink.muted, faint: colors.ink.faint, success: colors.success, danger: colors.danger, warning: colors.warning, white: colors.card.DEFAULT };
export const tokens = { spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 }, radius: { sm: 8, md: 16, lg: 24 }, contentWidth: 760, touchTarget: 44 };

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return { dark, accent: dark ? palette.brandDark : palette.brand, canvas: dark ? colors.canvas.dark : colors.canvas.DEFAULT, card: dark ? colors.card.dark : palette.white, line: dark ? colors.line.dark : colors.line.DEFAULT, text: dark ? palette.white : colors.ink.DEFAULT, muted: dark ? '#ADB1BC' : palette.muted };
}