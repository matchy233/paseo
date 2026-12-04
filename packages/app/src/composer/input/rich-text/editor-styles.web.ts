const STYLE_ID = "paseo-composer-editor-styles";

export const COMPOSER_EDITOR_CLASS = "composer-editor";
export const COMPOSER_EDITOR_HOST_CLASS = "composer-editor-host";

const CSS = `
[data-composer-scroller] {
  scrollbar-gutter: stable;
}
.${COMPOSER_EDITOR_HOST_CLASS} {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
}
.${COMPOSER_EDITOR_CLASS} {
  flex: 1 1 auto;
  cursor: text;
  outline: none;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-variant-ligatures: normal;
  font-feature-settings: normal;
}
.${COMPOSER_EDITOR_CLASS} p {
  margin: 0;
}
.${COMPOSER_EDITOR_CLASS} p.is-editor-empty:first-child::before {
  content: attr(data-placeholder);
  float: left;
  height: 0;
  pointer-events: none;
  color: var(--colors-foreground-extra-muted);
}
.${COMPOSER_EDITOR_CLASS} > :first-child {
  margin-top: 0;
}
.${COMPOSER_EDITOR_CLASS} > :last-child {
  margin-bottom: 0;
}
.${COMPOSER_EDITOR_CLASS} :is(h1, h2, h3, h4, h5, h6) {
  margin: 0.75em 0 0.25em;
  font-weight: 600;
  line-height: 1.3;
}
.${COMPOSER_EDITOR_CLASS} h1 { font-size: 1.35em; }
.${COMPOSER_EDITOR_CLASS} h2 { font-size: 1.2em; }
.${COMPOSER_EDITOR_CLASS} h3 { font-size: 1.08em; }
.${COMPOSER_EDITOR_CLASS} :is(h4, h5, h6) { font-size: 1em; }
.${COMPOSER_EDITOR_CLASS} h6 { color: var(--colors-foreground-muted); }
.${COMPOSER_EDITOR_CLASS} :is(ul, ol, blockquote, hr) {
  margin: 0.4em 0;
}
.${COMPOSER_EDITOR_CLASS} ul {
  padding-inline-start: max(1.25rem, 2ch);
  list-style-type: disc;
}
.${COMPOSER_EDITOR_CLASS} ul ul { list-style-type: circle; }
.${COMPOSER_EDITOR_CLASS} ul ul ul { list-style-type: square; }
.${COMPOSER_EDITOR_CLASS} ol {
  padding-inline-start: max(1.25rem, 3ch);
  list-style-type: decimal;
}
.${COMPOSER_EDITOR_CLASS} ol > li::marker {
  font-variant-numeric: tabular-nums;
}
.${COMPOSER_EDITOR_CLASS} ol > li[data-marker]::marker {
  content: attr(data-marker) " ";
}
${[3, 4, 5, 6, 7, 8, 9, 10]
  .map(
    (width) =>
      `.${COMPOSER_EDITOR_CLASS} ol:has(> li[data-marker-width="${width}"]) { padding-inline-start: max(1.25rem, ${width + 1}ch); }`,
  )
  .join("\n")}
.${COMPOSER_EDITOR_CLASS} blockquote {
  border-inline-start: 2px solid var(--colors-border);
  padding-inline-start: 0.8rem;
  color: var(--colors-foreground-muted);
}
.${COMPOSER_EDITOR_CLASS} hr {
  border: none;
  border-top: 1px solid var(--colors-border);
}
.${COMPOSER_EDITOR_CLASS} :not(pre) > code {
  font-family: var(--fontFamily-mono, monospace);
  font-size: 0.92em;
  background: color-mix(in srgb, var(--colors-foreground-muted) 14%, transparent);
  border-radius: 0.3em;
  padding: 0.05em 0.25em;
}
.${COMPOSER_EDITOR_CLASS} pre {
  margin: 0.4em 0;
  padding: 0.5em 0.75em;
  border-radius: 6px;
  background: var(--colors-surface2);
  font-family: var(--fontFamily-mono, monospace);
  font-size: 0.92em;
  white-space: pre-wrap;
}
.${COMPOSER_EDITOR_CLASS} pre code {
  font-family: inherit;
}
.${COMPOSER_EDITOR_CLASS} a.composer-rich-link {
  color: var(--colors-accent-bright, var(--colors-accent));
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: text;
}
.composer-rich-marker {
  color: var(--colors-foreground-extra-muted);
  font-weight: 400;
  font-style: normal;
  text-decoration: none;
}
.composer-rich-marker-hidden {
  display: none;
}
.${COMPOSER_EDITOR_CLASS} ul[data-type="taskList"] {
  list-style: none;
  padding: 0;
}
.${COMPOSER_EDITOR_CLASS} ul[data-type="taskList"] ul[data-type="taskList"] {
  padding-inline-start: 1.375rem;
}
.${COMPOSER_EDITOR_CLASS} li[data-checked] {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}
.${COMPOSER_EDITOR_CLASS} li[data-checked] > label {
  display: flex;
  align-items: center;
  flex: none;
  height: 1lh;
  cursor: pointer;
}
.${COMPOSER_EDITOR_CLASS} li[data-checked] > label input[type="checkbox"] {
  margin: 0;
  width: 0.95rem;
  height: 0.95rem;
  cursor: pointer;
}
.${COMPOSER_EDITOR_CLASS} li[data-checked] > div {
  flex: 1 1 auto;
  min-width: 0;
}
`;

export function installComposerEditorStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}
