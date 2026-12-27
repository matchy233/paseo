import React, { use } from "react";
import * as RN from "react-native";
import TextInputState from "react-native/Libraries/Components/TextInput/TextInputState";
import TextAncestorContext from "react-native/Libraries/Text/TextAncestorContext";
import { DEFAULT_UI_FONT_STACK } from "../../src/styles/theme";
import { createUnistylesElement, StyleSheet } from "./unistyles";

const styles = StyleSheet.create((theme) => {
  const family = theme?.fontFamily?.ui;
  return {
    interfaceFont: family && family !== DEFAULT_UI_FONT_STACK ? { fontFamily: family } : {},
  };
});

function createTextElement(Component) {
  const Themed = createUnistylesElement(Component);
  return function GpuiText(props) {
    if (use(TextAncestorContext)) return React.createElement(Themed, props);
    return React.createElement(Themed, { ...props, style: [styles.interfaceFont, props.style] });
  };
}

export const View = createUnistylesElement(RN.View);
export const Text = createTextElement(RN.Text);
export const ScrollView = createUnistylesElement(RN.ScrollView);
export const TextInput = createTextElement(RN.TextInput);
// Shared code asks `TextInput.State` which input has focus. The GPUI renderer tracks that
// but does not set the static, and the wrapper above would not carry it.
TextInput.State = TextInputState;
export const Pressable = createUnistylesElement(RN.Pressable);
export const Image = createUnistylesElement(RN.Image);
export const ImageBackground = createUnistylesElement(RN.ImageBackground);
export const FlatList = createUnistylesElement(RN.FlatList);
export const SectionList = createUnistylesElement(RN.SectionList);
export const TouchableOpacity = createUnistylesElement(RN.TouchableOpacity);
export const TouchableHighlight = createUnistylesElement(RN.TouchableHighlight);
export const TouchableWithoutFeedback = createUnistylesElement(RN.TouchableWithoutFeedback);
export const ActivityIndicator = createUnistylesElement(RN.ActivityIndicator);
export const KeyboardAvoidingView = createUnistylesElement(RN.KeyboardAvoidingView);
export const SafeAreaView = createUnistylesElement(RN.SafeAreaView);
export const Switch = createUnistylesElement(RN.Switch);
export const RefreshControl = createUnistylesElement(RN.RefreshControl);
export const VirtualizedList = createUnistylesElement(RN.VirtualizedList);
export const StatusBar = RN.StatusBar;
export const Animated = {
  ...RN.Animated,
  View: createUnistylesElement(RN.Animated.View),
  Text: createTextElement(RN.Animated.Text),
  ScrollView: createUnistylesElement(RN.Animated.ScrollView),
  Image: createUnistylesElement(RN.Animated.Image),
};
