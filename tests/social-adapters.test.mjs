import test from "node:test";
import assert from "node:assert/strict";
import { adapterMode, publishPost } from "../lib/social-adapters.ts";

const secret = "test-pinterest-token";

function pinterestEnv(extra = {}) {
  return {
    SOCIAL_ENABLED: "1",
    SOCIAL_TEST_MODE: "0",
    SOCIAL_PINTEREST_ENABLED: "1",
    PINTEREST_ACCESS_TOKEN: secret,
    PINTEREST_BOARD_ID: "123456789012",
    ...extra,
  };
}

const pin = {
  caption: "Check the gutter\nClear the outlet before heavy rain so water leaves the wall.\n\nGenerated with AI.",
  mediaUrl: "https://example.com/cover.jpg",
  link: "https://example.com/blog/gutter?lang=en",
};

test("Pinterest ohne Flagge, Token oder Board ist not configured und ruft nichts auf", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; throw new Error("called"); };
  for (const env of [
    {},
    pinterestEnv({ SOCIAL_PINTEREST_ENABLED: "" }),
    pinterestEnv({ PINTEREST_ACCESS_TOKEN: "" }),
    pinterestEnv({ PINTEREST_BOARD_ID: "" }),
    pinterestEnv({ PINTEREST_BOARD_ID: "not-a-number" }),
    pinterestEnv({ PINTEREST_APP_ID: "test-app-id" }),
  ]) {
    assert.equal(adapterMode("pinterest", env), "not_configured");
    const result = await publishPost("pinterest", pin, env, fetchImpl);
    assert.equal(result.status, "not_configured");
  }
  assert.equal(calls, 0);
});

test("Pinterest-Testmodus ist der Standard und ruft die API nicht auf", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; throw new Error("called"); };
  const env = pinterestEnv({ SOCIAL_TEST_MODE: undefined, PINTEREST_APP_ID: "test-app-id", PINTEREST_APP_SECRET: "test-app-secret" });
  delete env.SOCIAL_TEST_MODE;
  assert.equal(adapterMode("pinterest", env), "test_mode");
  const result = await publishPost("pinterest", pin, env, fetchImpl);
  assert.equal(result.status, "test_mode");
  assert.equal(calls, 0);
});

test("Pinterest bleibt aus, wenn der globale Schalter fehlt", async () => {
  let calls = 0;
  const result = await publishPost("pinterest", pin, pinterestEnv({ SOCIAL_ENABLED: "" }), async () => { calls += 1; throw new Error("called"); });
  assert.equal(result.status, "disabled");
  assert.equal(calls, 0);
});

test("Pinterest live legt einen Pin an und gibt kein Token zurück", async () => {
  const urls = [];
  const env = pinterestEnv();
  const result = await publishPost("pinterest", pin, env, async (url, init) => {
    urls.push(String(url));
    const body = JSON.parse(String(init.body));
    assert.equal(body.board_id, "123456789012");
    assert.equal(body.title, "Check the gutter");
    assert.match(body.description, /Generated with AI/);
    assert.equal(body.link, pin.link);
    assert.equal(body.media_source.source_type, "image_url");
    assert.equal(body.media_source.url, pin.mediaUrl);
    assert.equal(init.headers.Authorization, `Bearer ${secret}`);
    return new Response(JSON.stringify({ id: "pin-1" }), { status: 200 });
  });
  assert.equal(result.status, "published");
  assert.equal(result.externalId, "pin-1");
  assert.deepEqual(urls, ["https://api.pinterest.com/v5/pins"]);
});

test("optionale App-Daten erneuern den Token, bevor der Pin entsteht", async () => {
  const urls = [];
  const env = pinterestEnv({ PINTEREST_APP_ID: "test-app-id", PINTEREST_APP_SECRET: "test-app-secret" });
  const result = await publishPost("pinterest", pin, env, async (url, init) => {
    urls.push(String(url));
    if (String(url).includes("/oauth/token")) {
      assert.match(String(init.body), /grant_type=refresh_token/);
      assert.equal(String(init.headers.Authorization).startsWith("Basic "), true);
      return new Response(JSON.stringify({ access_token: "refreshed-token" }), { status: 200 });
    }
    assert.equal(init.headers.Authorization, "Bearer refreshed-token");
    return new Response(JSON.stringify({ id: "pin-2" }), { status: 200 });
  });
  assert.equal(result.status, "published");
  assert.deepEqual(urls, ["https://api.pinterest.com/v5/oauth/token", "https://api.pinterest.com/v5/pins"]);
});

test("ein Fehler im Live-Pfad nennt das Token nicht", async () => {
  const env = pinterestEnv();
  const result = await publishPost("pinterest", pin, env, async () => {
    throw new Error(`boom ${secret}`);
  });
  assert.equal(result.status, "failed");
  assert.equal(result.error.includes(secret), false);
});

test("Facebook ohne Variablen ist not configured, Testmodus ruft nichts auf", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; throw new Error("called"); };
  const bare = await publishPost("facebook", { caption: "hello" }, {}, fetchImpl);
  assert.equal(bare.status, "not_configured");
  const ready = {
    SOCIAL_ENABLED: "1",
    SOCIAL_FACEBOOK_ENABLED: "1",
    FACEBOOK_PAGE_ID: "1234567890",
    FACEBOOK_PAGE_ACCESS_TOKEN: "test-page-token",
    META_GRAPH_VERSION: "v21.0",
    META_APP_ID: "test-app-id",
    META_APP_SECRET: "test-app-secret",
  };
  const dry = await publishPost("facebook", { caption: "hello" }, ready, fetchImpl);
  assert.equal(dry.status, "test_mode");
  assert.equal(adapterMode("facebook", { ...ready, SOCIAL_TEST_MODE: "0", SOCIAL_ENABLED: "" }), "disabled");
  assert.equal(calls, 0);
});
