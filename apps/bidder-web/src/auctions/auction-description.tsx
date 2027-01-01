import { Fragment, type ReactNode } from 'react';
import { parseRichDescription } from '../../../../contracts/auction-description.ts';

export function AuctionDescription({ value }: { value: string }) {
  const ops = parseRichDescription(value);
  if (!ops) return <p style={{ whiteSpace: 'pre-wrap' }}>{value}</p>;
  const blocks: ReactNode[] = [];
  let line: ReactNode[] = [];
  let list: ReactNode[] = [];
  let listType: 'bullet' | 'ordered' | undefined;
  const flushList = () => {
    if (!list.length) return;
    blocks.push(listType === 'ordered' ? <ol key={blocks.length}>{list}</ol> : <ul key={blocks.length}>{list}</ul>);
    list = []; listType = undefined;
  };
  for (const op of ops) {
    const parts = op.insert.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (parts[i]) {
        let content: ReactNode = parts[i];
        if (op.attributes?.bold) content = <strong>{content}</strong>;
        if (op.attributes?.italic) content = <em>{content}</em>;
        if (op.attributes?.underline) content = <u>{content}</u>;
        if (op.attributes?.link) content = <a href={op.attributes.link}>{content}</a>;
        line.push(<Fragment key={line.length}>{content}</Fragment>);
      }
      if (i < parts.length - 1) {
        const kind = op.attributes?.list;
        if (kind) {
          if (listType !== kind) flushList();
          listType = kind; list.push(<li key={list.length}>{line}</li>);
        } else {
          flushList();
          const key = blocks.length;
          blocks.push(op.attributes?.header === 2 ? <h2 key={key}>{line}</h2> : op.attributes?.header === 3 ? <h3 key={key}>{line}</h3> : <p key={key}>{line.length ? line : <br />}</p>);
        }
        line = [];
      }
    }
  }
  flushList();
  return <div>{blocks}</div>;
}
