const { AndroidConfig, withAndroidStyles } = require("expo/config-plugins");

// React Native 0.86 measures text by advance width. Targeting Android 15+, a TextView defaults to
// wrapping by glyph bounds instead, which can need a pixel or two more for the same string, so
// text in a box that hugs it (the user message bubble) wraps its last word onto a line the box
// has no room for (#10152). TextView falls back to the theme for this attribute, so setting it
// on AppTheme restores the pre-15 advance-width layout everywhere.
//
// Remove once React Native measures with the same bounds TextView draws with
// (facebook/react-native#53286).
function withAndroidAdvanceTextWidth(config) {
  return withAndroidStyles(config, (modConfig) => {
    modConfig.modResults = AndroidConfig.Styles.assignStylesValue(modConfig.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: "android:useBoundsForWidth",
      value: "false",
    });
    return modConfig;
  });
}

module.exports = withAndroidAdvanceTextWidth;
