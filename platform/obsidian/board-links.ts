import type {BoardDocument} from "../../core/document.ts";

// Keep scanner and editor navigation in sync. Only visible text and user
// annotations participate, never program sources, file bytes or runtime data.
export function* wikiLinks(text?:string) {
  if (!text?.includes("[[")) return;
  for (const match of text.matchAll(/(?<!\\)\[\[([^\[\]\r\n|]+)(?:\|[^\[\]\r\n]*)?\]\]/gu)) {
    const link = match[1].trim();
    if (link && link.length <= 2048) yield link;
  }
}

export function boardLinks(doc:BoardDocument):string[] {
  const links = new Set<string>();
  function scan(value?:string) {
    for (const link of wikiLinks(value)) links.add(link);
  }
  for (const item of Object.values(doc.objects)) {
    switch (item.kind) {
      case "shape": case "connector": scan(item.note); scan(item.label); break;
      case "text": scan(item.text); break;
      case "section": scan(item.title); scan(item.description); break;
      case "mindmap":
        for (const topic of Object.values(item.topics)) { scan(topic.text); scan(topic.note); }
        break;
    }
  }
  return [...links];
}
