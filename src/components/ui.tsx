import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import {
  Modal, Pressable, ScrollView, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { fonts, useTheme } from '@/theme';
import { Icon, type IconName } from './icons';

type Variant = 'title' | 'h1' | 'h2' | 'h3' | 'num' | 'body' | 'strong' | 'small' | 'label';
const VARIANTS: Record<Variant, TextStyle> = {
  title: { fontFamily: fonts.head, fontSize: 30, lineHeight: 34 },
  h1: { fontFamily: fonts.head, fontSize: 24, lineHeight: 28 },
  h2: { fontFamily: fonts.headSemi, fontSize: 19, lineHeight: 24 },
  h3: { fontFamily: fonts.semi, fontSize: 16, lineHeight: 21 },
  num: { fontFamily: fonts.head, fontSize: 22, lineHeight: 26 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
  strong: { fontFamily: fonts.semi, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 17, letterSpacing: 0.6, textTransform: 'uppercase' },
};

/** Text in the app's fonts. Never smaller than 13. */
export function T({ v = 'body', color, style, ...rest }: TextProps & { v?: Variant; color?: string }) {
  const t = useTheme();
  return <Text maxFontSizeMultiplier={1.6} {...rest} style={[VARIANTS[v], { color: color ?? t.text }, style]} />;
}

export function Screen({ children, edges = ['top'] }: { children: ReactNode; edges?: ('top' | 'bottom')[] }) {
  const t = useTheme();
  return <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: t.bg }}>{children}</SafeAreaView>;
}

/** Top bar with an optional back button and one action on the right. */
export function Header({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 56, gap: 4 }}>
      {back ? (
        <IconButton icon="back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      ) : (
        <View style={{ width: 8 }} />
      )}
      <T v={back ? 'h1' : 'title'} style={{ flex: 1 }} numberOfLines={1} color={t.text}>{title}</T>
      {right}
    </View>
  );
}

export function IconButton({ icon, label, onPress, color, bg }: { icon: IconName; label: string; onPress: () => void; color?: string; bg?: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      android_ripple={{ color: t.border, borderless: true, radius: 24 }}
      style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: bg }}>
      <Icon name={icon} color={color ?? t.text} />
    </Pressable>
  );
}

type ButtonKind = 'main' | 'court' | 'plain' | 'danger';
export function Button({
  title, onPress, kind = 'plain', icon, disabled, style, small,
}: { title: string; onPress: () => void; kind?: ButtonKind; icon?: IconName; disabled?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const t = useTheme();
  const bg = kind === 'main' ? t.ball : kind === 'court' ? t.court : kind === 'danger' ? 'transparent' : t.cardAlt;
  const fg = kind === 'main' ? t.onBall : kind === 'court' ? t.onCourt : kind === 'danger' ? t.bad : t.text;
  return (
    <Pressable
      onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}
      android_ripple={{ color: 'rgba(0,0,0,0.15)' }}
      style={[{
        minHeight: small ? 48 : 52, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center',
        justifyContent: 'center', gap: 8, backgroundColor: bg, opacity: disabled ? 0.45 : 1, overflow: 'hidden',
        borderWidth: kind === 'danger' ? 1.5 : 0, borderColor: t.bad,
      }, style]}>
      {icon && <Icon name={icon} color={fg} size={20} />}
      <T v="h3" color={fg} style={{ fontFamily: fonts.bold, textAlign: 'center', flexShrink: 1 }}>{title}</T>
    </Pressable>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const base: ViewStyle = { backgroundColor: t.card, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: t.border, overflow: 'hidden' };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" android_ripple={{ color: t.border }} style={[base, style]}>{children}</Pressable>
  );
}

export function SectionTitle({ children, right }: { children: string; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 22, marginBottom: 8, minHeight: 28 }}>
      <T v="label" color={t.sub} style={{ flex: 1 }}>{children}</T>
      {right}
    </View>
  );
}

/** A row of choices where one is picked. */
export function Segmented<V extends string | number | boolean>({
  options, value, onChange, wrap,
}: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void; wrap?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: wrap ? 'wrap' : 'nowrap', gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={{
              flexGrow: 1, flexBasis: wrap ? 'auto' : 0, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, alignItems: 'center',
              justifyContent: 'center', backgroundColor: on ? t.court : t.cardAlt, borderWidth: 1.5, borderColor: on ? t.court : t.border,
            }}>
            <T v="strong" color={on ? t.onCourt : t.text} style={{ textAlign: 'center' }}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  const t = useTheme();
  const side = (delta: number, text: string) => {
    const off = value + delta < min || value + delta > max;
    return (
      <Pressable
        onPress={() => !off && onChange(value + delta)} accessibilityRole="button" accessibilityLabel={`${delta > 0 ? 'More' : 'Fewer'} ${label}`}
        style={{ width: 52, height: 48, borderRadius: 12, backgroundColor: t.cardAlt, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.35 : 1 }}>
        <T v="num">{text}</T>
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <T v="strong" style={{ flex: 1 }}>{label}</T>
      {side(-1, '−')}
      <T v="num" style={{ minWidth: 34, textAlign: 'center' }}>{value}</T>
      {side(1, '+')}
    </View>
  );
}

export function Field(props: TextInputProps & { big?: boolean }) {
  const t = useTheme();
  const { big, style, ...rest } = props;
  return (
    <TextInput
      placeholderTextColor={t.sub} maxFontSizeMultiplier={1.4} {...rest}
      style={[{
        minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: t.border, backgroundColor: t.bg, color: t.text, paddingHorizontal: 12,
        paddingVertical: 8, fontFamily: big ? fonts.head : fonts.medium, fontSize: big ? 24 : 16,
      }, style]}
    />
  );
}

/** What an empty screen says: what is missing and what to do next. */
export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 28, paddingHorizontal: 12, gap: 8 }}>
      <T v="h2" style={{ textAlign: 'center' }}>{title}</T>
      <T color={t.sub} style={{ textAlign: 'center' }}>{text}</T>
      {children && <View style={{ marginTop: 10, alignSelf: 'stretch', gap: 10 }}>{children}</View>}
    </View>
  );
}

/** A panel that slides up from the bottom. The Android back button closes it. */
export function Sheet({ visible, onClose, title, children, scroll = true }: { visible: boolean; onClose: () => void; title: string; children: ReactNode; scroll?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.overlay, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', paddingBottom: Math.max(insets.bottom, 12) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 6, paddingTop: 8 }}>
            <T v="h1" style={{ flex: 1 }} numberOfLines={2}>{title}</T>
            <IconButton icon="close" label="Close" onPress={onClose} />
          </View>
          {scroll ? (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, paddingTop: 8, gap: 12 }}>{children}</ScrollView>
          ) : (
            <View style={{ padding: 18, paddingTop: 8, gap: 12, flexShrink: 1 }}>{children}</View>
          )}
        </View>
      </View>
    </Modal>
  );
}

export function Tag({ text, color, filled }: { text: string; color: string; filled?: boolean }) {
  return (
    <View style={{ borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1.5, borderColor: color, backgroundColor: filled ? color : 'transparent', alignSelf: 'flex-start' }}>
      <T v="small" color={filled ? '#FFFFFF' : color} style={{ fontFamily: fonts.bold }}>{text}</T>
    </View>
  );
}

export function Row({ children, style, gap = 10 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function ProgressBar({ value, color, track }: { value: number; color: string; track?: string }) {
  const t = useTheme();
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: track ?? t.cardAlt, overflow: 'hidden' }}>
      <View style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
