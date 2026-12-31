import { copyFileSync, mkdirSync } from "node:fs";

/** The ignored demo assets are copied from the pinned devDependency before browser tests need them. */
export default function globalSetup() {
  mkdirSync("demo/vendor", { recursive: true });
  copyFileSync("node_modules/@lekoala/combobox/dist/combobox.min.js", "demo/vendor/combobox.min.js");
  copyFileSync("node_modules/@lekoala/combobox/dist/combobox.min.css", "demo/vendor/combobox.min.css");
  copyFileSync("node_modules/dropzone/dist/dropzone-min.js", "demo/vendor/dropzone-min.js");
  copyFileSync("node_modules/dropzone/dist/dropzone.css", "demo/vendor/dropzone.css");
}
