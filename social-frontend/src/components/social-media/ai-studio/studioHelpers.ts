export function topicFromCopy(brief: string, caption: string): string {
  const source = (brief.trim() || caption.replace(/^[\w]+:\s*/gm, "").replace(/#\S+/g, "")).trim();
  const sentence = source.split(/(?<=[.!?])\s+|\n/)[0]?.trim() ?? source;
  return sentence.replace(/\s+/g, " ").slice(0, 220) || "this post";
}

export function clipboardImageFiles(clipboard: DataTransfer | null | undefined): File[] {
  if (!clipboard) return [];
  const fromFiles = Array.from(clipboard.files ?? []).filter((file) => file.type.startsWith("image/"));
  if (fromFiles.length) return fromFiles;
  return Array.from(clipboard.items ?? [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
}
