import {
  DEFAULT_TOOLBAR,
  defineRichText,
  isSafeHref,
  type LinkPickerContext,
  type LinkPickerHandle,
  type LinkRequestResult,
  RichText,
  type RichTextElement,
  type RichTextOptions,
  type WritingAssistantLabels,
} from "@lekoala/rich-text";
import frenchAssistantLabels, { linkLabels as frenchLinkLabels } from "@lekoala/rich-text/locales/fr";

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
  requestLink: async ({ href, target }) => ({
    href: isSafeHref(href) && href ? href : "/documents/report",
    text: "Read the report",
    target: target === "_blank" ? "_self" : "_blank",
  }),
  linkLabels: frenchLinkLabels,
  renderLinkPicker({ container, text, select, signal }: LinkPickerContext) {
    container.append(document.createElement("span"));
    void text;
    select({ href: "/docs", text: "Documentation" });
    signal.addEventListener("abort", () => undefined);
    const handle: LinkPickerHandle = { cleanup: () => undefined };
    return handle;
  },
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
const structuredLink: LinkRequestResult = { href: "/docs", text: "Docs", target: "_blank" };
void structuredLink;
const legacyLinkRequest: RichTextOptions["requestLink"] = async ({ href }) => href;
void legacyLinkRequest;
const editor = new RichText(textarea, options);
editor.getMentions();
editor.refresh().sync();
editor.squire.undo();
editor.squire.insertHTML("<p>x</p>");
editor.dispose();

const element: RichTextElement = document.createElement("rich-text") as RichTextElement;
element.configure(options);
defineRichText();
