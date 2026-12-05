import { ApiError } from "../../../packages/contracts/src/index";

const tags = ["<think>", "</think>", "<thinking>", "</thinking>"];
const headers = [
  "thinking process:",
  "internal reasoning:",
  "chain of thought:",
];

// Keep only bounded delimiter/header lookahead; never buffer a reasoning body.
export class FinalAnswer {
  private pending = "";
  private depth = 0;
  private sawTag = false;
  private prefix = "";
  private started = false;
  private blocked = false;

  private visible(value: string): string {
    if (this.blocked) return "";
    if (this.started) return value;
    this.prefix += value;
    const normalized = this.prefix
      .toLowerCase()
      .replace(/^[\s#*_]+/u, "")
      .replace(/[*_]/g, "");
    if (headers.some((header) => normalized.startsWith(header))) {
      this.blocked = true;
      this.prefix = "";
      return "";
    }
    if (headers.some((header) => header.startsWith(normalized))) {
      if (this.prefix.length > 512) {
        this.blocked = true;
        this.prefix = "";
      }
      return "";
    }
    this.started = true;
    const result = this.prefix;
    this.prefix = "";
    return result;
  }

  write(value: string): string {
    if (this.blocked) return "";
    this.pending += value;
    let output = "";
    while (this.pending) {
      const index = this.pending.indexOf("<");
      if (index !== 0) {
        const end = index < 0 ? this.pending.length : index;
        if (!this.depth) output += this.pending.slice(0, end);
        this.pending = this.pending.slice(end);
        continue;
      }
      const lower = this.pending.toLowerCase();
      const tag = tags.find((candidate) => lower.startsWith(candidate));
      if (tag) {
        this.sawTag = true;
        if (tag.startsWith("</")) {
          if (!this.depth) {
            this.blocked = true;
            this.pending = "";
            return "";
          }
          this.depth--;
        } else this.depth++;
        this.pending = this.pending.slice(tag.length);
      } else if (tags.some((candidate) => candidate.startsWith(lower))) {
        break;
      } else {
        if (!this.depth) output += "<";
        this.pending = this.pending.slice(1);
      }
    }
    return this.visible(output);
  }

  finish(): string {
    // An unstructured thinking preamble has no reliable final-answer boundary.
    // Fail closed instead of guessing which part can safely be displayed.
    if (this.blocked || this.depth || this.pending.length > 2)
      throw new ApiError(502, "PROVIDER_ERROR");
    const tail = this.visible(this.pending);
    this.pending = "";
    if (this.blocked || (this.sawTag && !this.started))
      throw new ApiError(502, "PROVIDER_ERROR");
    const result = tail + this.prefix;
    this.prefix = "";
    return result;
  }
}
