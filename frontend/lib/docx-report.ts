import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import type { ReportModel, ReportSection } from "./report";

/** Renders a ReportModel as Word. Only reached through a dynamic import, so docx stays out of the initial bundle. */

export const DOCX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Bytes rather than a Blob, so the packing can be tested outside a browser. */
export async function renderReportDocx(model: ReportModel): Promise<ArrayBuffer> {
  // Word's own heading levels, so a compliance team can restyle or re-outline the file.
  const children: Block[] = [
    new Paragraph({ text: model.title, heading: HeadingLevel.TITLE }),
    new Paragraph({
      children: [new TextRun({ text: `${model.risk.level} risk — ${model.risk.score} out of 100`, bold: true })],
    }),
  ];

  if (model.meta.length > 0) {
    children.push(new Paragraph({
      children: [new TextRun({ text: model.meta.map((item) => `${item.label}: ${item.value}`).join("  ·  "), size: 18, color: "595959" })],
      spacing: { after: 240 },
    }));
  }

  for (const section of model.sections) {
    children.push(new Paragraph({
      text: section.heading,
      heading: HeadingLevel.HEADING_1,
      pageBreakBefore: section.newPage === true,
      spacing: { before: 240, after: 120 },
    }));
    children.push(...renderBody(section));
  }

  const doc = new Document({ sections: [{ children }] });
  return Packer.toArrayBuffer(doc);
}

type Block = Paragraph | Table;

function renderBody(section: ReportSection): Block[] {
  if (section.kind === "paragraph") {
    return [new Paragraph({ text: section.body, spacing: { after: 120 } })];
  }

  if (section.kind === "list") {
    return section.items.map((item, index) => new Paragraph({
      ...(section.ordered ? { text: `${index + 1}. ${item}` } : { text: item, bullet: { level: 0 } }),
      spacing: { after: 80 },
    }));
  }

  // A real table, so a blank sign-off line stays a fillable cell rather than a stray colon.
  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: section.pairs.map((pair) => new TableRow({
      children: [
        new TableCell({
          width: { size: 35, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ children: [new TextRun({ text: pair.label, bold: true })] })],
        }),
        new TableCell({
          width: { size: 65, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ text: pair.value || " " })],
        }),
      ],
    })),
  })];
}
