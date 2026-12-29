import React from 'react';
import { PixelRatio, StyleSheet, Text, type TextProps, type TextStyle } from 'react-native';

/**
 * Text that grows with the phone's text size up to `maxFontSizeMultiplier`, line height included.
 *
 * Android caps only the font size of a plain `<Text maxFontSizeMultiplier>` and still scales its
 * `lineHeight` in full, which pushes the words out of blocks that can't grow (short events, bars, day
 * cells). So this scales both itself.
 */
export function CappedText({ maxFontSizeMultiplier, style, ...rest }: TextProps) {
  const scale = Math.min(PixelRatio.getFontScale(), maxFontSizeMultiplier ?? Infinity);
  const flat: TextStyle = StyleSheet.flatten(style) ?? {};
  return (
    <Text
      {...rest}
      allowFontScaling={false}
      style={[flat, { fontSize: (flat.fontSize ?? 14) * scale }, flat.lineHeight !== undefined && { lineHeight: flat.lineHeight * scale }]}
    />
  );
}
