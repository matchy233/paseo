import { useCallback, useEffect, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  runOnJS,
} from "react-native-reanimated";

const DURATION_MS = 200;
const EASING = Easing.out(Easing.cubic);

interface AnimatedCollapseProps {
  open: boolean;
  children: ReactNode;
  /** Style for the content, so padding and margins animate with the rows instead of snapping. */
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

// Opens and closes a block of rows by animating its height and opacity.
//
// The content stays mounted until the close animation ends, so the rows can slide away rather
// than vanish. While nothing is animating, height is left unset and overflow visible: rows keep
// their natural layout and anything that draws outside them (hover cards, menus) is not clipped.
export function AnimatedCollapse({ open, children, contentStyle, testID }: AnimatedCollapseProps) {
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  const progress = useSharedValue(open ? 1 : 0);
  // Kept across remounts so a reopen animates to the last known height before it is re-measured.
  const contentHeight = useSharedValue(0);

  useEffect(() => {
    const duration = reducedMotion ? 0 : DURATION_MS;
    if (open) {
      setMounted(true);
      progress.value = withTiming(1, { duration, easing: EASING });
      return;
    }
    progress.value = withTiming(0, { duration, easing: EASING }, (finished) => {
      if (finished) runOnJS(setMounted)(false);
    });
  }, [open, reducedMotion, progress]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      contentHeight.value = event.nativeEvent.layout.height;
    },
    [contentHeight],
  );

  const animatedStyle = useAnimatedStyle(() => {
    if (progress.value >= 1) return { opacity: 1, overflow: "visible" };
    return {
      opacity: progress.value,
      overflow: "hidden",
      height: progress.value * contentHeight.value,
    };
  });

  if (!mounted && !open) return null;

  return (
    <Animated.View testID={testID} style={animatedStyle}>
      <View onLayout={handleLayout} style={contentStyle}>
        {children}
      </View>
    </Animated.View>
  );
}
