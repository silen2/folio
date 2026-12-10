import DefaultTheme from "vitepress/theme";
import type { Theme } from "vitepress";
import ShortcutExplorer from "./components/ShortcutExplorer.vue";
import JsonPathPlayground from "./components/JsonPathPlayground.vue";
import ThemeWidthPreview from "./components/ThemeWidthPreview.vue";
import "./custom.css";

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component("ShortcutExplorer", ShortcutExplorer);
    app.component("JsonPathPlayground", JsonPathPlayground);
    app.component("ThemeWidthPreview", ThemeWidthPreview);
  },
} satisfies Theme;
