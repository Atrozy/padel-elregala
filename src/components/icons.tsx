import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'play' | 'trophy' | 'ladder' | 'person' | 'gear' | 'plus' | 'back' | 'search' | 'camera' | 'undo' | 'trash'
  | 'edit' | 'check' | 'close' | 'chevron' | 'ball' | 'image' | 'swap' | 'bolt';

/** Simple line icons, drawn here so the app needs no icon font. */
export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  const p = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'play' && (<><Circle cx="9.5" cy="9.5" r="6.8" {...p} /><Circle cx="7.3" cy="8" r="1" fill={color} /><Circle cx="11.700" cy="8" r="1" fill={color} /><Circle cx="9.5" cy="11.700" r="1" fill={color} /><Path d="M14.500 14.500 20 20" {...p} strokeWidth={3.4} /><Circle cx="19.5" cy="5.5" r="2" fill={color} /></>)}
      {name === 'trophy' && (<><Path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" {...p} /><Path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8" {...p} /></>)}
      {name === 'ladder' && (<><Path d="M5 20V11M12 20V4M19 20v-6" {...p} strokeWidth={3.2} /></>)}
      {name === 'person' && (<><Circle cx="12" cy="8" r="4" {...p} /><Path d="M4 20a8 8 0 0 1 16 0" {...p} /></>)}
      {name === 'gear' && (<><Circle cx="12" cy="12" r="3" {...p} /><Path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" {...p} /></>)}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...p} strokeWidth={2.6} />}
      {name === 'back' && <Path d="M15 5l-7 7 7 7" {...p} strokeWidth={2.4} />}
      {name === 'chevron' && <Path d="M9 6l6 6-6 6" {...p} />}
      {name === 'search' && (<><Circle cx="11" cy="11" r="6.5" {...p} /><Path d="M16 16l4.5 4.5" {...p} /></>)}
      {name === 'camera' && (<><Path d="M4 8h3l1.5-2.5h7L17 8h3v11H4V8Z" {...p} /><Circle cx="12" cy="13" r="3.2" {...p} /></>)}
      {name === 'image' && (<><Rect x="3.5" y="5" width="17" height="14" rx="2" {...p} /><Circle cx="9" cy="10" r="1.6" {...p} /><Path d="M4 17l5-4 4 3 3-2 4 3" {...p} /></>)}
      {name === 'undo' && <Path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3" {...p} />}
      {name === 'trash' && <Path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6" {...p} />}
      {name === 'edit' && <Path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" {...p} />}
      {name === 'check' && <Path d="M5 12.5l4.5 4.5L19 7" {...p} strokeWidth={2.6} />}
      {name === 'close' && <Path d="M6 6l12 12M18 6 6 18" {...p} />}
      {name === 'swap' && <Path d="M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7" {...p} />}
      {name === 'bolt' && <Path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" {...p} />}
      {name === 'ball' && (<><Circle cx="12" cy="12" r="8.5" fill={color} /><Path d="M5.5 6.5c3 2.5 3 8.500 0 11M18.5 6.5c-3 2.500-3 8.500 0 11" stroke="rgba(0,0,0,0.35)" strokeWidth={1.4} fill="none" /></>)}
    </Svg>
  );
}
