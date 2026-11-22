import type { ReportModel, ReportSection } from "./report";

/**
 * Renders any ReportModel as a Word document (SCRUM-36).
 *
 * Takes the same model the PDF renderer takes, so the DPIA, the CPPA summary and the
 * standard report all reach .docx through one path: a new report costs a builder, not
 * a new renderer. The library is imported on demand, like jspdf, to keep it out of the
 * initial bundle for the many people who never export.
 */

/** Word's own heading styles, so a compliance team can restyle or re-outline the file. */
const TITLE = "Title";
const HEADING = "Heading1";

export const DOCX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Returns the file's bytes rather than a Blob, so the packing can be tested outside a
 * browser; the caller wraps them for download.
 */
export async function renderReportDocx(model: ReportModel): Promise<ArrayBuffer> {
  const { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } =
    await import("docx");

  type Block = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  const children: Block[] = [];

  children.push(new Paragraph({ text: model.title, heading: HeadingLevel.TITLE, style: TITLE }));
  children.push(new Paragraph({
    alignment: AlignmentType.LEFT,
    children: [new TextRun({ text: `${model.risk.level} risk — ${model.risk.score} out of 100`, bold: true })],
  }));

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
      style: HEADING,
      pageBreakBefore: section.newPage === true,
      spacing: { before: 240, after: 120 },
    }));
    children.push(...renderBody(section, { Paragraph, Table, TableCell, TableRow, TextRun, WidthType }) as Block[]);
  }

  const doc = new Document({ sections: [{ children }] });
  return Packer.toArrayBuffer(doc);
}

type Docx = {
  Paragraph: typeof import("docx").Paragraph;
  Table: typeof import("docx").Table;
  TableCell: typeof import("docx").TableCell;
  TableRow: typeof import("docx").TableRow;
  TextRun: typeof import("docx").TextRun;
  WidthType: typeof import("docx").WidthType;
};

function renderBody(section: ReportSection, d: Docx): unknown[] {
  if (section.kind === "paragraph") {
    return [new d.Paragraph({ text: section.body, spacing: { after: 120 } })];
  }

  if (section.kind === "list") {
    return section.items.map((item, index) => new d.Paragraph({
      // Numbered where the order carries meaning (priority), bulleted otherwise.
      ...(section.ordered ? { text: `${index + 1}. ${item}` } : { text: item, bullet: { level: 0 } }),
      spacing: { after: 80 },
    }));
  }

  // A real table, so a blank sign-off line stays a fillable cell rather than a stray colon.
  return [new d.Table({
    width: { size: 100, type: d.WidthType.PERCENTAGE },
    rows: section.pairs.map((pair) => new d.TableRow({
      children: [
        new d.TableCell({
          width: { size: 35, type: d.WidthType.PERCENTAGE },
          children: [new d.Paragraph({ children: [new d.TextRun({ text: pair.label, bold: true })] })],
        }),
        new d.TableCell({
          width: { size: 65, type: d.WidthType.PERCENTAGE },
          children: [new d.Paragraph({ text: pair.value || " " })],
        }),
      ],
    })),
  })];
}
