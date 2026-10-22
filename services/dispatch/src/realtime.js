/**
 * Realtime GPS adapter. Two modes behind one contract:
 *   publish(orderId, payload)  -> fan a GPS ping out to watchers of that order
 *   attach(httpServer)         -> local mode only: serve /ws?orderId=<id>
 *
 * - local: built-in WebSocket broadcast. No auth (dev/demo only - stated limit).
 * - supabase: Supabase Realtime Broadcast via the REST endpoint, on private
 *   per-order channels `order:<id>`; clients authenticate and RLS on
 *   realtime.messages (db/supabase-rls.sql) enforces who may watch/send.
 */
import { WebSocketServer } from 'ws';

export function createRealtime(env = process.env) {
  const mode = env.REALTIME_MODE || 'local';

  if (mode === 'supabase') {
    const url = env.SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('REALTIME_MODE=supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
    return {
      mode,
      attach: () => {},
      async publish(orderId, payload) {
        const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
          method: 'POST',
          headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ topic: `order:${orderId}`, event: 'gps', payload }] }),
        });
        if (!res.ok && res.status !== 202) {
          throw new Error(`supabase broadcast failed: ${res.status}`);
        }
      },
      close: async () => {},
    };
  }

  if (env.NODE_ENV === 'production') return { mode:'protected-polling', attach:()=>{}, publish:async()=>{}, close:async()=>{} };
  const watchers = new Map(); // orderId -> Set<ws>
  let wss = null;
  return {
    mode: 'local',
    attach(httpServer) {
      wss = new WebSocketServer({ noServer: true });
      httpServer.on('upgrade', (req, socket, head) => {
        const u = new URL(req.url, 'http://localhost');
        if (u.pathname !== '/ws') return; // let other upgrades through
        const orderId = u.searchParams.get('orderId');
        wss.handleUpgrade(req, socket, head, (ws) => {
          if (!watchers.has(orderId)) watchers.set(orderId, new Set());
          watchers.get(orderId).add(ws);
          ws.on('close', () => watchers.get(orderId)?.delete(ws));
        });
      });
    },
    async publish(orderId, payload) {
      const set = watchers.get(orderId);
      if (!set) return;
      const msg = JSON.stringify({ event: 'gps', payload });
      for (const ws of set) if (ws.readyState === ws.OPEN) ws.send(msg);
    },
    watcherCount: (orderId) => watchers.get(orderId)?.size || 0,
    async close() { wss?.close(); },
  };
}
