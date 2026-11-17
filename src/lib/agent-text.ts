/** Shared output boundary: both channels display plain text, never Markdown. */
export function normalizeAgentText(value: string): string {
  const urls: string[] = [];
  const protectedText = value.replace(/https?:\/\/[^\s)<>]+/g, (url) => {
    urls.push(url);
    return `\u0000URL${urls.length - 1}\u0000`;
  });
  return protectedText
    .replace(/```[^\n]*\n?/g, '')
    .replace(/!?\[([^\]\n]+)\]\(([^)\n]+)\)/g, '$1 ($2)')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/^\s*[-+•]\s+/gm, '')
    .replace(/[*_`#~]+/g, '')
    .replace(/\u0000URL(\d+)\u0000/g, (_, index: string) => urls[Number(index)] ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}