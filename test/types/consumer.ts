import {
  DEFAULT_TOOLBAR,
  defineRichText,
  isSafeHref,
  RichText,
  type RichTextElement,
  type RichTextOptions,
  type WritingAssistantLabels,
} from "@lekoala/rich-text";
import frenchAssistantLabels from "@lekoala/rich-text/locales/fr";

const textarea = document.createElement("textarea");
const options: RichTextOptions = {
  toolbar: [...DEFAULT_TOOLBAR],
  suggestions: [
    {
      trigger: "@",
      kind: "mention",
      search: async () => [{ id: "1", label: "A" }],
      getId: (item) => item.id,
      getLabel: (item) => item.label,
    },
  ],
  requestLink: async ({ href }) => (isSafeHref(href) ? href : null),
  writingAssistant: "auto",
  writingAssistantLabels: frenchAssistantLabels,
};
const assistantLabels: WritingAssistantLabels = {
  menuLabel: "Actions",
  proofread: "Proofread",
  rewrite: "Rewrite",
  shorten: "Shorten",
  expand: "Expand",
  customInstruction: "Custom instruction…",
  instructionTitle: "Custom instruction",
  instructionPlaceholder: "Instruction",
  instructionCancel: "Cancel",
  instructionGenerate: "Generate",
  previewLabel: "Suggestion",
  previewApply: "Apply",
  previewDismiss: "Dismiss",
  previewMeta: "{action}",
  activationTitle: "Writing assistant",
  activationDescription: "A model download is required.",
  activationEnable: "Enable AI",
  activationClose: "Close",
  activationProgress: "Downloading… {percent}%",
};
void assistantLabels;
const editor = new RichText(textarea, options);
editor.getMentions();
editor.refresh().sync();
editor.squire.undo();
editor.squire.insertHTML("<p>x</p>");
editor.dispose();

const element: RichTextElement = document.createElement("rich-text") as RichTextElement;
element.configure(options);
defineRichText();
