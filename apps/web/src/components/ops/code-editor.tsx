import { useEffect, useRef } from 'react';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { nginx } from '@codemirror/legacy-modes/mode/nginx';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { cn } from '@/lib/utils';
import { useTheme } from '@/lib/theme';

export type CodeLanguage = 'yaml' | 'json' | 'nginx' | 'shell' | 'ini' | 'text';

export function languageFor(filename: string): CodeLanguage {
  const n = filename.toLowerCase();
  if (/\.(ya?ml)$/.test(n) || n.endsWith('docker-compose.yml')) return 'yaml';
  if (n.endsWith('.json')) return 'json';
  if (n.endsWith('.conf') || n.includes('nginx')) return 'nginx';
  if (/\.(sh|bash|zsh)$/.test(n) || n.endsWith('.bashrc') || n.endsWith('.profile')) return 'shell';
  if (/\.(ini|env|properties|cnf|toml)$/.test(n) || n.endsWith('.env')) return 'ini';
  return 'text';
}

function lang(l: CodeLanguage): Extension {
  switch (l) {
    case 'yaml':
      return yaml();
    case 'json':
      return json();
    case 'nginx':
      return StreamLanguage.define(nginx);
    case 'shell':
      return StreamLanguage.define(shell);
    case 'ini':
      return StreamLanguage.define(properties);
    default:
      return [];
  }
}

function themeExt(dark: boolean): Extension {
  const palette = dark
    ? { kw: '#7aa2f7', str: '#9ece6a', num: '#ff9e64', com: '#6b7385', prop: '#7dcfff', fn: '#bb9af7' }
    : { kw: '#1d4ed8', str: '#15803d', num: '#b45309', com: '#7a8296', prop: '#0e7490', fn: '#7c3aed' };
  return [
    EditorView.theme(
      {
        '&': { backgroundColor: 'var(--bg-inset)', color: 'var(--text-primary)' },
        '.cm-content': { caretColor: 'var(--accent)', padding: '10px 0' },
        '.cm-gutters': { backgroundColor: 'var(--bg-inset)', color: 'var(--text-muted)', border: 'none', borderRight: '1px solid var(--border-hairline)' },
        '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
        '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-primary)' },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
          backgroundColor: 'color-mix(in srgb, var(--accent) 24%, transparent) !important',
        },
        '.cm-cursor': { borderLeftColor: 'var(--accent)' },
        '.cm-panels': { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' },
        '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--status-warn) 30%, transparent)' },
      },
      { dark },
    ),
    syntaxHighlighting(
      HighlightStyle.define([
        { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: palette.kw },
        { tag: [tags.string, tags.special(tags.string)], color: palette.str },
        { tag: [tags.number, tags.bool, tags.null, tags.atom], color: palette.num },
        { tag: [tags.comment, tags.lineComment, tags.blockComment], color: palette.com, fontStyle: 'italic' },
        { tag: [tags.propertyName, tags.attributeName, tags.definition(tags.propertyName)], color: palette.prop },
        { tag: [tags.function(tags.variableName), tags.variableName], color: palette.fn },
      ]),
    ),
  ];
}

/**
 * Thin CodeMirror 6 wrapper. Uncontrolled after mount: read the latest text
 * through `onChange`.
 */
export function CodeEditor({
  value,
  onChange,
  language = 'text',
  readOnly,
  className,
  onSave,
}: {
  value: string;
  onChange?: (v: string) => void;
  language?: CodeLanguage;
  readOnly?: boolean;
  className?: string;
  onSave?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const { resolved } = useTheme();
  const cbs = useRef({ onChange, onSave });
  cbs.current = { onChange, onSave };

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          keymap.of([
            { key: 'Mod-s', preventDefault: true, run: () => (cbs.current.onSave?.(), true) },
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
          ]),
          EditorState.readOnly.of(!!readOnly),
          EditorView.lineWrapping,
          lang(language),
          themeExt(resolved === 'dark'),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) cbs.current.onChange?.(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // re-create on language/theme/readOnly change; `value` is the initial doc
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, resolved, readOnly]);

  // replace the document when the caller loads a different file
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return <div ref={host} className={cn('cm-host min-h-0 overflow-hidden rounded-md border border-line', className)} />;
}
