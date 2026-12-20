import { COI_HEADERS, installCoi, withIsolationHeaders } from "../coiServiceWorker";

const ORIGIN = "https://gilador.github.io";
const PAGE = `${ORIGIN}/tumbleweed-dev/index.html`;

const coep = "Cross-Origin-Embedder-Policy";
const coop = "Cross-Origin-Opener-Policy";
const corp = "Cross-Origin-Resource-Policy";

describe("withIsolationHeaders", () => {
  it("adds COOP, COEP credentialless and CORP to a same-origin response, keeping status and headers", async () => {
    const res = new Response("hello", {
      status: 200,
      statusText: "OK",
      headers: { "Content-Type": "text/html", ETag: '"abc"' },
    });
    const out = withIsolationHeaders(res, PAGE, ORIGIN);
    expect(out).not.toBe(res);
    expect(out.status).toBe(200);
    expect(out.statusText).toBe("OK");
    expect(out.headers.get(coop)).toBe("same-origin");
    expect(out.headers.get(coep)).toBe("credentialless");
    expect(out.headers.get(corp)).toBe("cross-origin");
    expect(out.headers.get("Content-Type")).toBe("text/html");
    expect(out.headers.get("ETag")).toBe('"abc"');
    expect(await out.text()).toBe("hello");
  });

  it("keeps a 206 range answer intact", async () => {
    const res = new Response("abcd", {
      status: 206,
      statusText: "Partial Content",
      headers: { "Content-Range": "bytes 0-3/100", "Content-Length": "4", "Accept-Ranges": "bytes" },
    });
    const out = withIsolationHeaders(res, `${ORIGIN}/tumbleweed-dev/assets/x.wasm`, ORIGIN);
    expect(out.status).toBe(206);
    expect(out.statusText).toBe("Partial Content");
    expect(out.headers.get("Content-Range")).toBe("bytes 0-3/100");
    expect(out.headers.get(coep)).toBe("credentialless");
    expect(await out.text()).toBe("abcd");
  });

  it("keeps an existing CORP header and error statuses", () => {
    const res = new Response("nope", { status: 404, statusText: "Not Found", headers: { [corp]: "same-origin" } });
    const out = withIsolationHeaders(res, PAGE, ORIGIN);
    expect(out.status).toBe(404);
    expect(out.statusText).toBe("Not Found");
    expect(out.headers.get(corp)).toBe("same-origin");
    expect(out.headers.get(coop)).toBe("same-origin");
  });

  it("handles a null-body status", () => {
    const out = withIsolationHeaders(new Response(null, { status: 204 }), PAGE, ORIGIN);
    expect(out.status).toBe(204);
    expect(out.headers.get(coep)).toBe("credentialless");
  });

  it("leaves requests to other origins alone", () => {
    const res = new Response("model bytes", { status: 206 });
    expect(withIsolationHeaders(res, "https://huggingface.co/x/resolve/main/m.gguf", ORIGIN)).toBe(res);
  });

  it("leaves opaque, error and cors responses alone", () => {
    const err = Response.error();
    expect(withIsolationHeaders(err, PAGE, ORIGIN)).toBe(err);
    const fake = (type: string, status: number) => ({
      type,
      status,
      statusText: "",
      headers: new Headers(),
      body: null,
      bodyUsed: false,
    });
    for (const r of [fake("opaque", 0), fake("opaqueredirect", 0), fake("cors", 200)]) {
      expect(withIsolationHeaders(r, PAGE, ORIGIN)).toBe(r);
    }
  });

  it("does not rebuild a response that already has the headers, or a used body", async () => {
    const ok = new Response("x", { headers: { ...COI_HEADERS, [corp]: "cross-origin" } });
    expect(withIsolationHeaders(ok, PAGE, ORIGIN)).toBe(ok);
    const used = new Response("x");
    await used.text();
    expect(withIsolationHeaders(used, PAGE, ORIGIN)).toBe(used);
  });

  it("falls back to the original when the response cannot be rebuilt", () => {
    const res = new Response("x");
    const out = withIsolationHeaders(res, PAGE, ORIGIN, () => {
      throw new RangeError("bad status");
    });
    expect(out).toBe(res);
  });

  it("leaves a request with an unparsable URL alone", () => {
    const res = new Response("x");
    expect(withIsolationHeaders(res, "not a url", ORIGIN)).toBe(res);
  });
});

describe("installCoi", () => {
  it("wraps whatever a later fetch handler answers with", async () => {
    const listeners: ((e: never) => void)[] = [];
    installCoi({ location: { origin: ORIGIN }, addEventListener: (_t, l) => listeners.push(l as never) });
    expect(listeners).toHaveLength(1);
    let answered: Promise<Response> | null = null;
    const event = {
      request: { url: PAGE },
      respondWith(r: Response | PromiseLike<Response>) {
        answered = Promise.resolve(r);
      },
    };
    listeners[0](event as never);
    // what workbox does after our listener ran
    event.respondWith(Promise.resolve(new Response("<html>", { status: 200 })));
    const res = await answered!;
    expect(res.headers.get(coop)).toBe("same-origin");
    expect(res.headers.get(coep)).toBe("credentialless");
    expect(await res.text()).toBe("<html>");
  });

  it("passes a rejected answer through as a rejection", async () => {
    const listeners: ((e: never) => void)[] = [];
    installCoi({ location: { origin: ORIGIN }, addEventListener: (_t, l) => listeners.push(l as never) });
    let answered: Promise<Response> | null = null;
    const event = {
      request: { url: PAGE },
      respondWith(r: Response | PromiseLike<Response>) {
        answered = Promise.resolve(r);
      },
    };
    listeners[0](event as never);
    event.respondWith(Promise.reject(new Error("offline")));
    await expect(answered!).rejects.toThrow("offline");
  });
});
