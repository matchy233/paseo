import { useCallback, useEffect, useState, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

const DURATION_MS = 200;
const OPEN_EASING = Easing.out(Easing.cubic);
const CLOSE_EASING = Easing.in(Easing.cubic);

interface AnimatedCollapseProps {
  open: boolean;
  children: ReactNode;
}

export function AnimatedCollapse({ open, children }: AnimatedCollapseProps) {
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  const progress = useSharedValue(open ? 1 : 0);
  const contentHeight = useSharedValue(0);

  useEffect(() => {
    const duration = reducedMotion ? 0 : DURATION_MS;
    if (open) {
      setMounted(true);
      progress.value = withTiming(1, { duration, easing: OPEN_EASING });
      return;
    }
    progress.value = withTiming(0, { duration, easing: CLOSE_EASING }, (finished) => {
      if (finished) scheduleOnRN(setMounted, false);
    });
  }, [open, reducedMotion, progress]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      contentHeight.value = event.nativeEvent.layout.height;
    },
    [contentHeight],
  );

  // Lay out the full group on opening so SidebarListScroll can reveal its final bounds.
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    overflow: open && progress.value >= 1 ? "visible" : "hidden",
    height: open ? undefined : progress.value * contentHeight.value,
  }));
  const rowMotion = useAnimatedStyle(() => ({
    transform: [{ translateY: open ? (progress.value - 1) * contentHeight.value : 0 }],
  }));

  if (!mounted && !open) return null;

  return (
    <Animated.View
      style={animatedStyle}
      pointerEvents={open ? "box-none" : "none"}
      aria-hidden={!open}
    >
      <Animated.View style={rowMotion}>
        <View onLayout={handleLayout}>{children}</View>
      </Animated.View>
    </Animated.View>
  );
}
