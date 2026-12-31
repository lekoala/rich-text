import { copyFileSync, mkdirSync } from "node:fs";

/** The ignored demo assets are copied from the pinned devDependency before browser tests need them. */
export default function globalSetup() {
  mkdirSync("demo/vendor", { recursive: true });
  copyFileSync("node_modules/@lekoala/combobox/dist/combobox.min.js", "demo/vendor/combobox.min.js");
  copyFileSync("node_modules/@lekoala/combobox/dist/combobox.min.css", "demo/vendor/combobox.min.css");
}
