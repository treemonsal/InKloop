import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
class Bucket {
  objects = new Map();
  async put(key, value, options) {
    if (options?.onlyIf?.etagDoesNotMatch === "*" && this.objects.has(key))
      return null;
    this.objects.set(
      key,
      typeof value === "string"
        ? new TextEncoder().encode(value)
        : new Uint8Array(value),
    );
    return { key };
  }
  async delete(key) {
    this.objects.delete(key);
  }
  async get(key) {
    const bytes = this.objects.get(key);
    return bytes
      ? {
          json: async () => JSON.parse(new TextDecoder().decode(bytes)),
          arrayBuffer: async () => bytes.slice().buffer,
        }
      : null;
  }
  async list({ prefix, startAfter = "", limit = 1000 }) {
    return {
      objects: [...this.objects.keys()]
        .filter((k) => k.startsWith(prefix) && k > startAfter)
        .sort()
        .slice(0, limit)
        .map((key) => ({ key })),
    };
  }
}
const env = { BUCKET: new Bucket() };
const request = (path, method = "GET", body, actor = "alice", extra = {}) =>
  new Request("https://inkloop.test" + path, {
    method,
    headers: {
      ...(actor ? { "oai-authenticated-user-id": actor } : {}),
      ...extra,
    },
    ...(body ? { body } : {}),
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  });
const rpc = async (name, args = {}, actor = "alice") =>
  (
    await worker.fetch(
      request(
        "/mcp",
        "POST",
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
        actor,
      ),
      env,
    )
  ).json();
/** What an open notebook gets on its next poll, `wait` ms from now. */
const poll = async (actor = "alice", after = "", wait = 3100) => {
  const now = Date.now;
  Date.now = () => now() + wait;
  try {
    const response = await worker.fetch(
      request(
        "/api/bridge?after=" + encodeURIComponent(after),
        "GET",
        undefined,
        actor,
      ),
      env,
    );
    return await response.json();
  } finally {
    Date.now = now;
  }
};
const submit = async (
  actor = "alice",
  id = "submission-1",
  pageId = "page-1",
  task = "x² = 9",
) => {
  const form = new FormData();
  form.set(
    "metadata",
    JSON.stringify({
      id,
      notebookId: "math",
      pageId,
      prompt: "Transcribe exactly.",
      task,
      subject: "Mathematik",
      language: "de",
      createdAt: Date.now(),
    }),
  );
  form.set(
    "image",
    new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    }),
    "answer.png",
  );
  return worker.fetch(
    request("/api/bridge/submission", "POST", form, actor),
    env,
  );
};
test("authenticated workspace and submission transfer without cross-user access", async () => {
  assert.equal(
    (await worker.fetch(request("/api/bridge", "GET", undefined, null), env))
      .status,
    401,
  );
  assert.equal(
    (
      await worker.fetch(
        request("/api/bridge", "GET", undefined, "alice", {
          origin: "https://evil.example",
        }),
        env,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await worker.fetch(
        request(
          "/api/bridge/workspace",
          "PUT",
          JSON.stringify({
            activeNotebook: "math",
            notebooks: [
              {
                id: "math",
                name: "Mathematik",
                subject: "Mathematik",
                language: "de",
              },
            ],
          }),
        ),
        env,
      )
    ).status,
    200,
  );
  assert.equal((await submit()).status, 200);
  const result = await rpc("inkloop_read_submission");
  assert.equal(result.result.content[1].type, "image");
  assert.equal(result.result.content[1].mimeType, "image/png");
  assert.equal(JSON.parse(result.result.content[0].text).task, "x² = 9");
  const other = await rpc(
    "inkloop_read_submission",
    { submission_id: "submission-1" },
    "bob",
  );
  assert.equal(other.result.isError, true);
});
test("MCP responses and tasks return to browser through stable cursor pagination", async () => {
  const saved = await rpc("inkloop_write_response", {
    submission_id: "submission-1",
    transcription: "x = 3",
    feedback: "Und −3?",
    next_task: "x² = 16",
  });
  assert.ok(!saved.result.isError);
  const task = await rpc("inkloop_set_task", {
    task: "Differentiate x².",
    notebook_id: "math",
    language: "en",
  });
  assert.ok(!task.result.isError);
  const status = await poll();
  assert.equal(status.events.length, 2);
  assert.ok(
    status.events.some(
      (e) => e.type === "response" && e.transcription === "x = 3",
    ),
  );
  assert.ok(
    status.events.some((e) => e.type === "task" && e.language === "en"),
  );
  const later = await poll("alice", status.cursor);
  assert.deepEqual(later.events, []);
  const other = await poll("bob");
  assert.deepEqual(other.events, []);
  assert.equal(
    (
      await rpc("inkloop_write_response", {
        submission_id: "unknown",
        transcription: "x",
        feedback: "y",
      })
    ).result.isError,
    true,
  );
});
test("an answer that is written slowly is not skipped by a faster later one", async () => {
  const actor = "slow";
  await submit(actor, "first", "page-1");
  await submit(actor, "second", "page-1");
  const answer = (id) =>
    rpc(
      "inkloop_write_response",
      { submission_id: id, transcription: id, feedback: id },
      actor,
    );
  // The first answer has its time already but reaches the storage last.
  const put = env.BUCKET.put;
  let release;
  const held = new Promise((resolve) => (release = resolve));
  env.BUCKET.put = async function (key, ...rest) {
    if (key.includes("/events/")) {
      env.BUCKET.put = put;
      await held;
    }
    return put.call(this, key, ...rest);
  };
  const first = answer("first");
  await new Promise((resolve) => setTimeout(resolve, 20));
  await answer("second");
  const early = await poll(actor, "", 0);
  assert.deepEqual(early, { ok: true, events: [], cursor: "" });
  release();
  await first;
  const status = await poll(actor, early.cursor);
  assert.deepEqual(
    status.events.map((e) => e.submissionId),
    ["first", "second"],
  );
});
test("MCP discovery and tool list expose all four operations", async () => {
  for (const method of ["server/discover", "initialize", "tools/list"]) {
    const response = await worker.fetch(
      request(
        "/mcp",
        "POST",
        JSON.stringify({ jsonrpc: "2.0", id: 1, method }),
        null,
      ),
      env,
    );
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.ok(result.result);
    if (method === "tools/list") assert.equal(result.result.tools.length, 4);
  }
});

test("resending a submission keeps the original image and metadata", async () => {
  await submit("retry");
  assert.equal(
    (await submit("retry", "submission-1", "page-1", "Changed task")).status,
    200,
  );
  const result = await rpc("inkloop_read_submission", {}, "retry");
  assert.equal(JSON.parse(result.result.content[0].text).task, "x² = 9");
});

test("deleting a page removes private copies and feedback with an idempotent retry", async () => {
  await submit("delete", "older", "other-page");
  await submit("delete");
  await submit("other");
  const response = await rpc(
    "inkloop_write_response",
    {
      submission_id: "submission-1",
      transcription: "x",
      feedback: "y",
    },
    "delete",
  );
  assert.ok(!response.result.isError);
  const remove = () =>
    worker.fetch(
      request(
        "/api/bridge/page/page-1",
        "DELETE",
        JSON.stringify({
          submissionIds: ["submission-1"],
        }),
        "delete",
      ),
      env,
    );
  assert.equal((await remove()).status, 200);
  assert.equal((await remove()).status, 200);
  assert.equal(
    (
      await rpc(
        "inkloop_read_submission",
        { submission_id: "submission-1" },
        "delete",
      )
    ).result.isError,
    true,
  );
  const latest = await rpc("inkloop_read_submission", {}, "delete");
  assert.equal(JSON.parse(latest.result.content[0].text).id, "older");
  assert.ok(
    !(await rpc("inkloop_read_submission", {}, "other")).result.isError,
  );
  const events = await (
    await worker.fetch(request("/api/bridge", "GET", undefined, "delete"), env)
  ).json();
  assert.deepEqual(events.events, []);
  assert.equal((await submit("delete")).status, 409);
});

test("an empty library replaces the last published notebook index", async () => {
  const actor = "empty-library";
  const empty = { activeNotebook: "", activePage: "", notebooks: [] };
  const send = (value) =>
    worker.fetch(
      request("/api/bridge/workspace", "PUT", JSON.stringify(value), actor),
      env,
    );
  const notebook = {
    id: "math",
    name: "Mathematik",
    subject: "Mathematik",
    language: "de",
  };
  assert.equal(
    (
      await send({
        activeNotebook: "math",
        activePage: "page-1",
        notebooks: [notebook],
      })
    ).status,
    200,
  );
  assert.equal((await send(empty)).status, 200);
  const result = await rpc("inkloop_get_workspace", {}, actor);
  assert.deepEqual(JSON.parse(result.result.content[0].text).workspace, empty);
});

test("public entry keeps owner storage and ChatGPT bridge scoped to the signed-in account", async () => {
  const hosted = {
    BUCKET: new Bucket(),
    INKLOOP_LEGACY_OWNER_EMAIL: "owner@example.test",
  };
  const visitor = { "oai-authenticated-user-email": "visitor@example.test" };
  const owner = { "oai-authenticated-user-email": "owner@example.test" };
  assert.equal(
    (
      await worker.fetch(
        request("/api/session", "GET", undefined, null),
        hosted,
      )
    ).status,
    401,
  );
  const scope = async (id, headers) =>
    (
      await (
        await worker.fetch(
          request("/api/session", "GET", undefined, id, headers),
          hosted,
        )
      ).json()
    ).workspace;
  assert.equal(await scope("site-owner", owner), "workspace");
  const visitorScope = await scope("site-visitor", visitor);
  assert.match(visitorScope, /^account-[a-f0-9]{64}$/);
  assert.notEqual(visitorScope, await scope("another-visitor", visitor));
  const bridge = (scope) =>
    worker.fetch(
      request("/api/bridge", "GET", undefined, "site-visitor", {
        ...visitor,
        "x-inkloop-workspace": scope,
      }),
      hosted,
    );
  assert.equal((await bridge("workspace")).status, 409);
  assert.equal((await bridge(visitorScope)).status, 200);
});

test("malformed MCP requests get a JSON-RPC error instead of a crash", async () => {
  for (const body of ["null", "[]", "42", "{"]) {
    const response = await worker.fetch(
      request("/mcp", "POST", body, "alice"),
      env,
    );
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
});

test("chat responses older than the retention window are pruned on the next write", async () => {
  const actor = "retention";
  await submit(actor, "fresh", "page-1");
  const prefix = "users/" + actor + "/events/";
  const stale = prefix + "0000000000001-old.json";
  env.BUCKET.objects.set(stale, new TextEncoder().encode("{}"));
  const response = await rpc(
    "inkloop_write_response",
    { submission_id: "fresh", transcription: "x", feedback: "y" },
    actor,
  );
  assert.ok(!response.result.isError);
  assert.equal(env.BUCKET.objects.has(stale), false);
  const events = await poll(actor);
  assert.equal(events.events.length, 1);
  assert.equal(events.events[0].submissionId, "fresh");
});

test("page deletion finds legacy submissions and never removes another page", async () => {
  const actor = "page-index";
  await submit(actor, "legacy", "page-a");
  await submit(actor, "kept", "page-b");
  const prefix = "users/" + actor + "/";
  // Simulate data uploaded before page markers existed.
  env.BUCKET.objects.delete(prefix + "pages/page-a/legacy");
  const response = await worker.fetch(
    request(
      "/api/bridge/page/page-a",
      "DELETE",
      JSON.stringify({ submissionIds: ["kept"] }),
      actor,
    ),
    env,
  );
  assert.equal(response.status, 200);
  const read = (id) =>
    rpc("inkloop_read_submission", { submission_id: id }, actor);
  assert.equal((await read("legacy")).result.isError, true);
  assert.ok(!(await read("kept")).result.isError);
});

test("the service worker always starts a complete version of the app", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const source = await readFile("public/sw.js", "utf8");
  const root = "https://inkloop.test/";
  const page = (body, status = 200) =>
    new Response(body, {
      status,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  const stores = new Map();
  const keyOf = (request) => String(request.url ?? request);
  const open = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const entries = stores.get(name);
    return {
      match: async (request) => entries.get(keyOf(request))?.clone(),
      put: async (request, response) =>
        void entries.set(keyOf(request), response),
      addAll: async (urls) => {
        for (const url of urls) entries.set(url, await network(url));
      },
    };
  };
  const listeners = {};
  let network = async () => page("version 1");
  runInNewContext(source, {
    URL,
    Response,
    Promise,
    // The limit for a slow network passes at once.
    setTimeout: (run) => setTimeout(run, 20),
    fetch: (request) => network(request),
    self: {
      location: new URL("sw.js", root),
      clients: { claim() {} },
      addEventListener: (name, run) => (listeners[name] = run),
    },
    caches: {
      open: async (name) => open(name),
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
      match: async (request) => {
        for (const name of stores.keys()) {
          const hit = await open(name).match(request);
          if (hit) return hit;
        }
      },
    },
  });
  const dispatch = async (name, event = {}) => {
    const work = [];
    let response;
    listeners[name]({
      waitUntil: (promise) => work.push(promise),
      respondWith: (promise) => (response = promise),
      ...event,
    });
    const result = await response;
    await Promise.all(work);
    return result;
  };
  const start = async () => {
    const request = { method: "GET", mode: "navigate", url: root };
    const response = await Promise.race([
      dispatch("fetch", { request }),
      new Promise((resolve) => setTimeout(() => resolve(page("hangs")), 400)),
    ]);
    return response.text();
  };
  await dispatch("install");

  // A new version is online, but its scripts never reached this device.
  network = async () => page("version 2");
  assert.equal(await start(), "version 2");
  network = async () => {
    throw new TypeError("offline");
  };
  assert.equal(await start(), "version 1", "offline after a deployment");
  network = () => new Promise(() => {});
  assert.equal(await start(), "version 1", "Wi-Fi without internet");
  network = async () => page("Bad gateway", 502);
  assert.equal(await start(), "version 1", "server outage");
  network = async () => page("Not found", 404);
  assert.equal(await start(), "Not found");
});
