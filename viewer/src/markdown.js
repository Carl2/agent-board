import { marked } from "marked";
import DOMPurify from "dompurify";
import { esc } from "./model.js";

const renderer = new marked.Renderer();
renderer.html = ({ text }) => esc(text);

export function markdownToHtml(text, sanitize = (h) => DOMPurify.sanitize(h)) {
  const html = marked.parse(String(text ?? ""), { gfm: true, breaks: true, async: false, renderer });
  return sanitize(html);
}
