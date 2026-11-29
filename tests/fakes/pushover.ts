import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakePushover {
  url: string;
  /** Each request body, decoded. */
  received: Record<string, string>[];
  close: () => Promise<void>;
}

/** A local stand-in for api.pushover.net; replies with `status` (default 200). */
export async function startFakePushover(status = 200): Promise<FakePushover> {
  const received: Record<string, string>[] = [];
  const server: Server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      received.push(Object.fromEntries(new URLSearchParams(body)));
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ status: status === 200 ? 1 : 0 }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/1/messages.json`,
    received,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
