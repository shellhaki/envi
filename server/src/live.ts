// One Durable Object per project holds the WebSockets of the apps watching it and tells them when it
// changes. Sockets hibernate between messages, so an idle watcher costs almost nothing.

import { DurableObject } from "cloudflare:workers";
import type { Live } from "./deps";

const CHANGED = JSON.stringify({ type: "changed" });

export class ProjectLive extends DurableObject {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    // Apps send "ping" to keep the connection open; answering here doesn't wake the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // The Worker has already checked who is asking; this only accepts the socket.
  async fetch(): Promise<Response> {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async changed(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(CHANGED);
      } catch {
        // Already closing; nothing to tell.
      }
    }
  }

  async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    try {
      socket.close(code, "closing");
    } catch {
      // Codes like 1005 can't be sent back; the socket is gone either way.
    }
  }
}

export function durableLive(namespace: DurableObjectNamespace<ProjectLive>): Live {
  const stub = (projectId: string) => namespace.get(namespace.idFromName(projectId));
  return {
    changed: (projectId) => stub(projectId).changed(),
    async connect(projectId, request) {
      const response = await stub(projectId).fetch(request);
      // A new Response, because the one from the object has read-only headers and middleware adds some.
      return new Response(null, { status: response.status, webSocket: response.webSocket });
    },
  };
}
