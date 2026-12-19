// PDF -> resume text with line layout preserved. Shared by resume-review
// (free general review) and resume-strengthen (Pro, per scholarship).

// unpdf's own extractText({ mergePages: true }) flattens every line on a
// page into one continuous, space-joined string — it throws away line
// breaks entirely, not just page breaks. That was the actual bug behind
// the manuscript view reading as an undifferentiated wall of text: section
// headers, job titles, and bullets all ran together with no structure to
// mirror in the "red-ink" view, even though the frontend already supports
// preserving line breaks (`white-space: pre-wrap`).
//
// This walks the PDF's raw text items ourselves (via pdf.js, which unpdf's
// getDocumentProxy wraps) and reconstructs the resume's actual line
// layout: a visual row change becomes a line break, and a noticeably
// bigger vertical gap (a section boundary, a blank line between entries)
// becomes a blank line. Word spacing is reconstructed the same way, from
// horizontal gaps between glyph runs, since many PDF generators encode a
// space as positioning rather than an actual space character.
//
// This assumes a single visual column, which covers every resume we've
// seen — pdf.js emits text items in content-stream order, and a true
// multi-column layout could interleave text from two columns. If that
// ever shows up in practice, this needs column-aware grouping by x-range.
export async function extractResumeLayoutText(pdf: any): Promise<string> {
  const numPages: number = pdf.numPages;
  const pageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const items = content.items as Array<{ str?: string; transform: number[]; width?: number; height?: number; hasEOL?: boolean }>;

    const lines: string[] = [];
    let currentLine = "";
    let lastEndX: number | null = null;
    let lastY: number | null = null;

    for (const item of items) {
      if (typeof item.str !== "string") continue; // skip marked-content entries
      const x = item.transform[4];
      const y = item.transform[5];
      const height = item.height || 10;

      // A vertical jump from the previous glyph run means we've moved to
      // a new visual row — flush the line in progress.
      if (lastY !== null && Math.abs(y - lastY) > height * 0.5) {
        if (currentLine) lines.push(currentLine);
        // A much bigger jump reads as a paragraph/section break in the
        // original layout — keep it as a blank line rather than
        // collapsing every gap to the same single line spacing.
        if (Math.abs(y - lastY) > height * 1.6) lines.push("");
        currentLine = "";
        lastEndX = null;
      }

      if (lastEndX !== null && x - lastEndX > height * 0.15 && !currentLine.endsWith(" ") && !item.str.startsWith(" ")) {
        currentLine += " ";
      }
      currentLine += item.str;
      lastEndX = x + (item.width || 0);
      lastY = y;

      if (item.hasEOL) {
        lines.push(currentLine);
        currentLine = "";
        lastEndX = null;
        lastY = null;
      }
    }
    if (currentLine) lines.push(currentLine);
    pageTexts.push(lines.join("\n"));
  }

  return pageTexts
    .join("\n\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
