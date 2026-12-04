import { Extension, InputRule, wrappingInputRule } from "@tiptap/core";
import { Paragraph } from "@tiptap/extension-paragraph";
import type { NodeType } from "@tiptap/pm/model";
import { StarterKit } from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import {
  ComposerBlockExtensions,
  ComposerBoldExtension,
  ComposerCodeBlockExtension,
  ComposerCodeExtension,
  ComposerItalicExtension,
  ComposerLinkExtension,
  ComposerListExtensions,
  ComposerStrikeExtension,
  ComposerTaskItemExtension,
  ComposerTaskListExtension,
  convertBulletItemToTask,
} from "./doc";
import { ComposerMarkdownSourceExtension } from "./markdown-source";
import {
  COMPOSER_UNDO_GROUP_DELAY,
  type ComposerChangeKind,
  groupUndoByChangeKind,
} from "./undo-grouping";

function listMarkerInputRule(find: RegExp, listType: "bulletList" | "orderedList"): InputRule {
  return new InputRule({
    find,
    handler: ({ state, range, match, chain }) => {
      const marker = match.groups?.marker ?? "-";
      const space = match.groups?.space ?? " ";
      const carried = match.groups?.carried ?? "";
      // Nested lists would serialize flat, so accept only top-level paragraphs.
      const $from = state.doc.resolve(range.from);
      if ($from.parent.type.name !== "paragraph" || $from.depth !== 1) return null;
      const command = chain()
        .deleteRange(range)
        .wrapInList(
          listType,
          listType === "orderedList" ? { start: Number.parseInt(marker, 10) || 1 } : {},
        )
        .updateAttributes("listItem", { marker, space });
      (carried ? command.insertContent(carried) : command).run();
      return undefined;
    },
  });
}

const bulletToTaskInputRule = new InputRule({
  find: /^\[([ xX])\] $/,
  handler: ({ state, range, match, chain }) => {
    const $from = state.doc.resolve(range.from);
    const item = $from.node(-1);
    if ($from.parent.type.name !== "paragraph" || item?.type.name !== "listItem") return null;
    if (!["-", "*", "+"].includes((item.attrs as { marker?: string }).marker ?? "")) return null;
    const checked = (match[1] ?? " ").toLowerCase() === "x";
    chain()
      .command(({ tr }) => {
        convertBulletItemToTask(tr, range.from, range.to, checked);
        return true;
      })
      .run();
    return undefined;
  },
});

function taskInputRule(type: NodeType): InputRule {
  const rule = wrappingInputRule({
    find: /^- \[([ xX])\] $/,
    type,
    getAttributes: (match) => ({ checked: match[1]?.toLowerCase() === "x" }),
  });
  return new InputRule({
    find: rule.find,
    handler: (props) =>
      props.state.doc.resolve(props.range.from).depth === 1 ? rule.handler(props) : null,
  });
}

const blockquoteInputRule = new InputRule({
  find: /^>(\s)$/,
  handler: ({ state, range, match, chain }) => {
    const $from = state.doc.resolve(range.from);
    if ($from.parent.type.name !== "paragraph" || $from.depth !== 1) return null;
    chain()
      .deleteRange(range)
      .wrapIn("blockquote", { prefix: `>${match[1] ?? " "}` })
      .run();
    return undefined;
  },
});

/** Require a space after *** or ___ to preserve bold typing. Lists and quotes cannot serialize rules. */
const horizontalRuleInputRule = new InputRule({
  find: /^(---|\*\*\*|___)\s?$/,
  handler: ({ state, range, match, chain }) => {
    const source = match[0] ?? "---";
    if (!source.startsWith("---") && !/\s$/.test(source)) return null;
    const $from = state.doc.resolve(range.from);
    if ($from.parent.type.name !== "paragraph" || $from.depth !== 1) return null;
    chain()
      .deleteRange(range)
      .setHorizontalRule()
      .command(({ tr }) => {
        const $pos = tr.selection.$from;
        const index = $pos.index(0) - 1;
        if (index < 0) return true;
        const rulePos = $pos.posAtIndex(index, 0);
        const rule = tr.doc.nodeAt(rulePos);
        if (rule?.type.name === "horizontalRule") {
          tr.setNodeMarkup(rulePos, undefined, { ...rule.attrs, source });
        }
        return true;
      })
      .run();
    return undefined;
  },
});

/** Require a space to preserve PR references; lists and quotes cannot serialize headings. */
const headingInputRule = new InputRule({
  find: /^(#{1,6})(\s)$/,
  handler: ({ state, range, match, chain }) => {
    const $from = state.doc.resolve(range.from);
    if ($from.parent.type.name !== "paragraph" || $from.depth !== 1) return null;
    chain()
      .deleteRange(range)
      .setNode("heading", { level: match[1]?.length ?? 1, space: match[2] ?? " " })
      .run();
    return undefined;
  },
});

/** Decide grouping in dispatch middleware before the history plugin applies the transaction. */
const ComposerUndoGroupingExtension = Extension.create<
  Record<string, never>,
  { previous: ComposerChangeKind | null }
>({
  name: "composer-undo-grouping",
  addStorage() {
    return { previous: null };
  },
  dispatchTransaction({ transaction, next }) {
    this.storage.previous = groupUndoByChangeKind(transaction, this.storage.previous);
    next(transaction);
  },
});

const blockExtensions = ComposerBlockExtensions.map((extension) => {
  if (extension.name === "blockquote") {
    return extension.extend({ addInputRules: () => [blockquoteInputRule] });
  }
  if (extension.name === "horizontalRule") {
    return extension.extend({ addInputRules: () => [horizontalRuleInputRule] });
  }
  if (extension.name === "heading") {
    return extension.extend({ addInputRules: () => [headingInputRule] });
  }
  return extension;
});

const listExtensions = ComposerListExtensions.map((extension) =>
  extension.name === "listItem"
    ? extension
    : extension.extend({
        addInputRules() {
          return this.name === "bulletList"
            ? [
                listMarkerInputRule(/^(?<marker>[*+])(?<space>\s)$/, "bulletList"),
                listMarkerInputRule(
                  /^(?<marker>-)(?<space>[ \t]+)(?<carried>[^\s[])$/,
                  "bulletList",
                ),
              ]
            : [listMarkerInputRule(/^(?<marker>\d+[.)])(?<space>\s)$/, "orderedList")];
        },
      }),
);

const MARKDOWN_OFF = {
  blockquote: false,
  bulletList: false,
  codeBlock: false,
  heading: false,
  horizontalRule: false,
  listItem: false,
  link: false,
  orderedList: false,
  underline: false,
  dropcursor: false,
  gapcursor: false,
  trailingNode: false,
  code: false,
  listKeymap: false,
  italic: false,
  bold: false,
  strike: false,
  paragraph: false,
} as const;

/** Plain lines only: every typed or pasted character stays literal. */
export function createLiteralExtensions(options: { placeholder: () => string }) {
  return [
    StarterKit.configure({
      ...MARKDOWN_OFF,
      undoRedo: { newGroupDelay: COMPOSER_UNDO_GROUP_DELAY },
    }),
    Paragraph.extend({ selectable: false }),
    Placeholder.configure({ placeholder: options.placeholder }),
    ComposerUndoGroupingExtension,
  ];
}

export function createComposerExtensions(options: {
  placeholder: () => string;
  onOpenLink?: (href: string) => void;
}) {
  return [
    StarterKit.configure({
      blockquote: false,
      bulletList: false,
      codeBlock: false,
      heading: false,
      horizontalRule: false,
      listItem: false,
      link: false,
      orderedList: false,
      underline: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      code: false,
      listKeymap: false,
      undoRedo: { newGroupDelay: COMPOSER_UNDO_GROUP_DELAY },
      italic: false,
      bold: false,
      strike: false,
      paragraph: false,
    }),
    // Ctrl/Cmd+click would node-select and outline the whole line.
    Paragraph.extend({ selectable: false }),
    Placeholder.configure({ placeholder: options.placeholder }),
    ComposerUndoGroupingExtension,
    ComposerMarkdownSourceExtension,
    ComposerLinkExtension.configure({ onOpenLink: options.onOpenLink }),
    ComposerItalicExtension,
    ComposerBoldExtension,
    ComposerStrikeExtension,
    ComposerCodeExtension,
    // Tiptap's fence rule allows unserializable lists and quotes; Enter on a top-level fence converts.
    ComposerCodeBlockExtension.extend({ addInputRules: () => [] }),
    ...blockExtensions,
    ...listExtensions,
    ComposerTaskListExtension,
    ComposerTaskItemExtension.extend({
      addInputRules() {
        return [taskInputRule(this.type), bulletToTaskInputRule];
      },
    }),
  ];
}
