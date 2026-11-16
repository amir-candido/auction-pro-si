export interface InvoiceEmailSnapshot {
  invoiceNumber: string;
  auctionTitle: string;
  currency: string;
  total: string;
  paymentTerms: string;
  invoiceFooter?: string | null;
  lines?: Array<{ lotNumber: string; lotTitle: string; lineTotal: string; currency: string }>;
}

export interface SettlementStaffDigestSnapshot {
  auctionTitle: string;
  invoiceCount: number;
  currency: string;
}

export function renderInvoiceEmail(snapshot: InvoiceEmailSnapshot, to: string) {
  const lines = snapshot.lines ?? [];
  const htmlRows = lines
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.lotNumber)}</td><td>${escapeHtml(line.lotTitle)}</td><td>${escapeHtml(line.lineTotal)} ${escapeHtml(line.currency)}</td></tr>`,
    )
    .join('');
  const subject = `Invoice ${snapshot.invoiceNumber} from ${snapshot.auctionTitle}`;
  const textBody = [
    `Invoice ${snapshot.invoiceNumber}`,
    snapshot.auctionTitle,
    ...lines.map(
      (line) => `${line.lotNumber} ${line.lotTitle}: ${line.lineTotal} ${line.currency}`,
    ),
    `Total: ${snapshot.total} ${snapshot.currency}`,
    snapshot.paymentTerms,
  ].join('\n');
  return {
    subject,
    to,
    htmlBody: `<h1>Invoice ${escapeHtml(snapshot.invoiceNumber)}</h1><p>${escapeHtml(snapshot.auctionTitle)}</p><table><tbody>${htmlRows}</tbody></table><p>Total: ${escapeHtml(snapshot.total)} ${escapeHtml(snapshot.currency)}</p><p>${escapeHtml(snapshot.paymentTerms)}</p>${snapshot.invoiceFooter ? `<p>${escapeHtml(snapshot.invoiceFooter)}</p>` : ''}`,
    textBody,
  };
}

export function renderSettlementStaffDigest(snapshot: SettlementStaffDigestSnapshot, to: string) {
  const invoiceCount =
    Number.isInteger(snapshot.invoiceCount) && snapshot.invoiceCount >= 0
      ? snapshot.invoiceCount
      : 0;
  const subject = `Settlement invoices ready for ${snapshot.auctionTitle}`;
  const textBody = `${snapshot.auctionTitle} has ${invoiceCount} settlement invoice${invoiceCount === 1 ? '' : 's'} ready. Currency: ${snapshot.currency}.`;
  return {
    subject,
    to,
    htmlBody: `<h1>Settlement invoices ready</h1><p>${escapeHtml(snapshot.auctionTitle)}</p><p>${invoiceCount} invoice${invoiceCount === 1 ? '' : 's'} ready for staff review.</p><p>Currency: ${escapeHtml(snapshot.currency)}</p>`,
    textBody,
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
