// SSE fan-out hub. One backend, many browser tabs (usually one). On connect a
// client gets a full snapshot, then incremental tick/health events.
//
//   client connects --> register(res) --> send "snapshot"
//   feed updates     --> broadcast("tick"|"health") --> all clients
//   client closes    --> unregister
//
import type { ServerResponse } from "node:http";
import type { StreamEvent } from "./model.js";

export class SseHub {
  private clients = new Set<ServerResponse>();

  register(res: ServerResponse, snapshot: StreamEvent): void {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });
    res.write(`retry: 2000\n\n`);
    this.send(res, snapshot);
    this.clients.add(res);

    const heartbeat = setInterval(() => {
      // Comment line keeps the connection alive through proxies.
      try {
        res.write(`: ping\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 15_000);

    res.on("close", () => {
      clearInterval(heartbeat);
      this.clients.delete(res);
    });
  }

  broadcast(event: StreamEvent): void {
    for (const res of this.clients) this.send(res, event);
  }

  get clientCount(): number {
    return this.clients.size;
  }

  private send(res: ServerResponse, event: StreamEvent): void {
    try {
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    } catch {
      this.clients.delete(res);
    }
  }
}
