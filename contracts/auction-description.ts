export const DESCRIPTION_PREFIX = 'auctionpro-rich-v1:';

export type DescriptionOp = { insert: string; attributes?: { bold?: true; italic?: true; underline?: true; link?: string; header?: 2 | 3; list?: 'bullet' | 'ordered' } };

export function parseRichDescription(value: string): DescriptionOp[] | null {
  if (!value.startsWith(DESCRIPTION_PREFIX)) return null;
  try {
    const document: unknown = JSON.parse(value.slice(DESCRIPTION_PREFIX.length));
    if (!document || typeof document !== 'object' || Array.isArray(document) || Object.keys(document).join() !== 'ops') return null;
    const ops = (document as { ops: unknown }).ops;
    if (!Array.isArray(ops) || !ops.length || ops.length > 10000) return null;
    for (const op of ops) {
      if (!op || typeof op !== 'object' || Array.isArray(op) || Object.keys(op).some(k => k !== 'insert' && k !== 'attributes') || typeof op.insert !== 'string' || !op.insert) return null;
      if (op.attributes !== undefined) {
        const a = op.attributes;
        if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
        for (const [key, item] of Object.entries(a)) {
          if (['bold', 'italic', 'underline'].includes(key) && item === true) continue;
          if (key === 'link' && typeof item === 'string' && /^(https?:\/\/|mailto:)/i.test(item)) continue;
          if (key === 'header' && (item === 2 || item === 3) && op.insert === '\n') continue;
          if (key === 'list' && (item === 'bullet' || item === 'ordered') && op.insert === '\n') continue;
          return null;
        }
        if (a.header && a.list) return null;
      }
    }
    if (!ops[ops.length - 1].insert.endsWith('\n')) return null;
    return ops as DescriptionOp[];
  } catch { return null; }
}
