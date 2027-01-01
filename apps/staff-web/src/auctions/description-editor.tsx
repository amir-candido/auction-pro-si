import { useEffect, useRef } from 'react';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import { DESCRIPTION_PREFIX, parseRichDescription } from '../../../../contracts/auction-description.ts';

export function DescriptionEditor({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (value: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<Quill | null>(null);
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    const host = container.current!;
    const target = document.createElement('div');
    host.appendChild(target);
    const quill = new Quill(target, {
      theme: 'snow',
      formats: ['header', 'bold', 'italic', 'underline', 'list', 'link'],
      modules: { toolbar: [[{ header: [2, 3, false] }], ['bold', 'italic', 'underline'], [{ list: 'ordered' }, { list: 'bullet' }], ['link', 'clean']] },
    });
    quill.root.setAttribute('aria-label', 'Description');
    quill.root.setAttribute('role', 'textbox');
    quill.root.setAttribute('aria-multiline', 'true');
    const toolbar = host.querySelector('.ql-toolbar');
    for (const [selector, label] of Object.entries({ '.ql-header': 'Text style', '.ql-bold': 'Bold', '.ql-italic': 'Italic', '.ql-underline': 'Underline', '.ql-list[value="ordered"]': 'Numbered list', '.ql-list[value="bullet"]': 'Bullet list', '.ql-link': 'Insert link', '.ql-clean': 'Clear formatting' })) {
      toolbar?.querySelector(selector)?.setAttribute('aria-label', label);
    }
    editor.current = quill;
    quill.on('text-change', (_delta, _old, source) => {
      if (source === 'user') callback.current(quill.getText().trim() ? DESCRIPTION_PREFIX + JSON.stringify({ ops: quill.getContents().ops }) : '');
    });
    return () => { editor.current = null; host.replaceChildren(); };
  }, []);
  useEffect(() => {
    const quill = editor.current;
    if (!quill) return;
    const current = DESCRIPTION_PREFIX + JSON.stringify({ ops: quill.getContents().ops });
    if (current === value || (!value && quill.getText() === '\n')) return;
    const ops = parseRichDescription(value);
    if (ops) quill.setContents(ops, 'silent');
    else quill.setText(value, 'silent');
  }, [value]);
  useEffect(() => { editor.current?.enable(!disabled); }, [disabled]);
  return <div ref={container} className="auction-description-editor" />;
}
