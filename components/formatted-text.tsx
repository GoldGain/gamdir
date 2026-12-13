import type { ReactNode } from "react";
import { instructionBlocks } from "@/lib/task-work";

/**
 * Renders admin-authored brief text as paragraphs, bullets and numbered items.
 * It normalises legacy literal "\n" sequences before rendering, so old rows no
 * longer show backslash characters in the worker or reviewer UI.
 */
export function FormattedText({ text, className = "" }: { text: string | null | undefined; className?: string }) {
  const blocks = instructionBlocks(text);
  if (blocks.length === 0) return null;

  const nodes: ReactNode[] = [];
  let index = 0;
  while (index < blocks.length) {
    const block = blocks[index];
    if (block.type === "paragraph") {
      nodes.push(<p key={`p-${index}`} className={className}>{block.text}</p>);
      index += 1;
      continue;
    }

    const listType = block.type;
    const items: string[] = [];
    while (index < blocks.length && blocks[index].type === listType) {
      items.push(blocks[index].text);
      index += 1;
    }
    const List = listType === "bullet" ? "ul" : "ol";
    nodes.push(
      <List key={`${listType}-${index}`} className={`${listType === "bullet" ? "list-disc" : "list-decimal"} ml-5 space-y-1.5 ${className}`}>
        {items.map((item, itemIndex) => <li key={`${listType}-${index}-${itemIndex}`}>{item}</li>)}
      </List>,
    );
  }

  return <div className="space-y-2">{nodes}</div>;
}

export default FormattedText;
