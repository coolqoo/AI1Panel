import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { t } from '@ai1panel/shared';
import { cn } from '@/lib/utils';

export type TerminalState = 'connecting' | 'connected' | 'closed' | 'error';

export interface TerminalTarget {
  kind: 'local' | 'container' | 'ssh';
  /** ssh host id */
  hostId?: number;
  containerId?: string;
  command?: string;
  user?: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64encode = (s: string) => {
  let bin = '';
  for (const byte of enc.encode(s)) bin += String.fromCharCode(byte);
  return btoa(bin);
};
const b64decode = (s: string) => dec.decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

function wsUrl(nodeId: number, target: TerminalTarget, cols: number, rows: number): string {
  const q = new URLSearchParams({ kind: target.kind, cols: String(cols), rows: String(rows) });
  if (target.kind === 'ssh' && target.hostId) q.set('id', String(target.hostId));
  if (target.kind === 'container') {
    q.set('containerid', target.containerId ?? '');
    q.set('command', target.command || '/bin/sh');
    if (target.user) q.set('user', target.user);
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/api/nodes/${nodeId}/ws/terminal?${q}`;
}

/**
 * xterm.js bound to the console's terminal bridge. Speaks 1Panel's frame
 * protocol: {type:'cmd', data:<base64>} | {type:'resize'} | {type:'heartbeat'}.
 */
export function TerminalView({
  nodeId,
  target,
  active = true,
  onState,
  reconnectKey = 0,
  className,
}: {
  nodeId: number;
  target: TerminalTarget;
  active?: boolean;
  onState?: (s: TerminalState, message?: string) => void;
  reconnectKey?: number;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const [, force] = useState(0);
  const stateCb = useRef(onState);
  stateCb.current = onState;

  useEffect(() => {
    if (!host.current) return;
    const styles = getComputedStyle(document.documentElement);
    const xterm = new Terminal({
      cursorBlink: true,
      fontFamily: styles.getPropertyValue('--font-mono') || 'JetBrains Mono, monospace',
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: 5000,
      theme: {
        background: styles.getPropertyValue('--terminal-bg').trim() || '#0f1218',
        foreground: '#e6e9ef',
        cursor: '#60a5fa',
        selectionBackground: 'rgba(96,165,250,0.3)',
        black: '#1b1f27',
        brightBlack: '#5c6370',
        blue: '#60a5fa',
        brightBlue: '#93c5fd',
        green: '#4ade80',
        brightGreen: '#86efac',
        red: '#f87171',
        yellow: '#facc15',
        cyan: '#22d3ee',
        magenta: '#c084fc',
        white: '#e6e9ef',
      },
    });
    const fitAddon = new FitAddon();
    xterm.loadAddon(fitAddon);
    xterm.open(host.current);
    term.current = xterm;
    fit.current = fitAddon;
    try {
      fitAddon.fit();
    } catch {
      /* hidden container */
    }

    stateCb.current?.('connecting');
    xterm.writeln(`\x1b[90m${t('terminal.connecting')}\x1b[0m`);
    const ws = new WebSocket(wsUrl(nodeId, target, xterm.cols || 120, xterm.rows || 32));
    let alive = true;
    const send = (obj: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(obj));

    ws.onmessage = (ev) => {
      let msg: { type?: string; data?: string; status?: string; message?: string };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        xterm.write(String(ev.data));
        return;
      }
      if (msg.type === 'cmd' && msg.data) xterm.write(b64decode(msg.data));
      else if (msg.type === 'status' && msg.status === 'connected') {
        stateCb.current?.('connected');
        send({ type: 'resize', cols: xterm.cols, rows: xterm.rows });
        xterm.focus();
      } else if (msg.type === 'error') {
        xterm.writeln(`\r\n\x1b[31m${msg.message ?? 'error'}\x1b[0m`);
        stateCb.current?.('error', msg.message);
      } else if (msg.type === 'close') {
        xterm.writeln(`\r\n\x1b[90m${msg.message ?? t('terminal.disconnected')}\x1b[0m`);
      }
    };
    ws.onclose = () => {
      if (!alive) return;
      xterm.writeln(`\r\n\x1b[90m${t('terminal.disconnected')}\x1b[0m`);
      stateCb.current?.('closed');
    };
    ws.onerror = () => stateCb.current?.('error');

    const dataSub = xterm.onData((d) => send({ type: 'cmd', data: b64encode(d) }));
    const resizeSub = xterm.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }));
    const heartbeat = window.setInterval(() => send({ type: 'heartbeat', timestamp: String(Date.now()) }), 20_000);
    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {
        /* ignore */
      }
    });
    ro.observe(host.current);
    force((n) => n + 1);

    return () => {
      alive = false;
      window.clearInterval(heartbeat);
      ro.disconnect();
      dataSub.dispose();
      resizeSub.dispose();
      ws.close();
      xterm.dispose();
      term.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId, target.kind, target.hostId, target.containerId, target.command, target.user, reconnectKey]);

  useEffect(() => {
    if (active && term.current) {
      requestAnimationFrame(() => {
        try {
          fit.current?.fit();
        } catch {
          /* ignore */
        }
        term.current?.focus();
      });
    }
  }, [active]);

  return <div ref={host} className={cn('xterm-host h-full w-full bg-terminal', className)} />;
}
