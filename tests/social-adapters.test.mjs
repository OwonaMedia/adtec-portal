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

test("Pinterest live ist durch die Einzelbild-Sperre blockiert und ruft nichts auf", async () => {
  // Einzelbild-Sperre (Firmin 29.12.2026, Go 31.12.2026): Ein Pin ist ein
  // Post, der nur aus einem Bild besteht. Vor der Sperre pinte dieser
  // Test einen Live-Pin; die Regel aendert die Wahrheit: blockiert,
  // kein einziger API-Aufruf (auch kein Token-Refresh vorher).
  const urls = [];
  const env = pinterestEnv({ PINTEREST_APP_ID: "test-app-id", PINTEREST_APP_SECRET: "test-app-secret" });
  const result = await publishPost("pinterest", pin, env, async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ id: "pin-1" }), { status: 200 });
  });
  assert.equal(result.status, "blocked");
  assert.match(result.error, /single_image_post_blocked/);
  assert.equal(result.error.includes(secret), false);
  assert.deepEqual(urls, []);
});

test("ein Fehler im Live-Pfad nennt das Token nicht", async () => {
  // Facebook-Textpost (kein Medium, kein Bild-Post) mit werfendem Fetch:
  // Der Fehlschlag bleibt 'failed' und das Token taucht nicht auf.
  const env = {
    SOCIAL_ENABLED: "1",
    SOCIAL_TEST_MODE: "0",
    SOCIAL_FACEBOOK_ENABLED: "1",
    FACEBOOK_PAGE_ID: "1234567890",
    FACEBOOK_PAGE_ACCESS_TOKEN: secret,
    META_GRAPH_VERSION: "v21.0",
    META_APP_ID: "test-app-id",
    META_APP_SECRET: "test-app-secret",
  };
  const result = await publishPost("facebook", { caption: "hello" }, env, async () => {
    throw new Error(`boom ${secret}`);
  });
  assert.equal(result.status, "failed");
  assert.equal(result.error.includes(secret), false);
});

const fbLiveEnv = {
  SOCIAL_ENABLED: "1",
  SOCIAL_TEST_MODE: "0",
  SOCIAL_FACEBOOK_ENABLED: "1",
  FACEBOOK_PAGE_ID: "1234567890",
  FACEBOOK_PAGE_ACCESS_TOKEN: "test-page-token",
  META_GRAPH_VERSION: "v21.0",
  META_APP_ID: "test-app-id",
  META_APP_SECRET: "test-app-secret",
};

test("Einzelbild-Sperre: Facebook mit Bild blockiert, Textpost geht durch", async () => {
  let calls = 0;
  const noCall = async () => { calls += 1; throw new Error("called"); };
  const blocked = await publishPost(
    "facebook",
    { caption: "hello", mediaUrl: "https://example.com/cover.jpg" },
    fbLiveEnv,
    noCall,
  );
  assert.equal(blocked.status, "blocked");
  assert.match(blocked.error, /single_image_post_blocked/);
  assert.equal(calls, 0);
  const text = await publishPost(
    "facebook",
    { caption: "hello" },
    fbLiveEnv,
    async () => new Response(JSON.stringify({ id: "fb1" }), { status: 200 }),
  );
  assert.equal(text.status, "published");
  assert.equal(text.externalId, "fb1");
});

test("Einzelbild-Sperre: Instagram-Bild blockiert und ruft nichts auf", async () => {
  let calls = 0;
  const env = {
    SOCIAL_ENABLED: "1",
    SOCIAL_TEST_MODE: "0",
    SOCIAL_INSTAGRAM_ENABLED: "1",
    INSTAGRAM_BUSINESS_ACCOUNT_ID: "1234567890",
    INSTAGRAM_ACCESS_TOKEN: "test-ig-token",
    META_GRAPH_VERSION: "v21.0",
    META_APP_ID: "test-app-id",
    META_APP_SECRET: "test-app-secret",
  };
  const result = await publishPost(
    "instagram",
    { caption: "hello", mediaUrl: "https://example.com/cover.jpg" },
    env,
    async () => { calls += 1; throw new Error("called"); },
  );
  assert.equal(result.status, "blocked");
  assert.match(result.error, /single_image_post_blocked/);
  assert.equal(calls, 0);
});

test("Video-Pfade bleiben erlaubt: YouTube, TikTok und LinkedIn posten weiter", async () => {
  const ytEnv = {
    SOCIAL_ENABLED: "1",
    SOCIAL_TEST_MODE: "0",
    SOCIAL_YOUTUBE_ENABLED: "1",
    YT_CLIENT_ID: "test-client-id",
    YT_CLIENT_SECRET: "test-client-secret",
    YT_REFRESH_TOKEN: "test-refresh-token",
  };
  const videoBytes = new Uint8Array(64).fill(7);
  const yt = await publishPost(
    "youtube",
    { caption: "Reel", mediaUrl: "https://example.com/reel.mp4" },
    ytEnv,
    async (url, init) => {
      const u = String(url);
      if (u.includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "ya29.test" }), { status: 200 });
      }
      if (u === "https://example.com/reel.mp4") {
        return new Response(videoBytes, { status: 200 });
      }
      if (u.includes("upload/youtube")) {
        return new Response("", { status: 200, headers: { location: "https://upload.example/yt" } });
      }
      if (u === "https://upload.example/yt") {
        return new Response(JSON.stringify({ id: "yt1" }), { status: 200 });
      }
      throw new Error(`unexpected ${u} ${init?.method ?? ""}`);
    },
  );
  assert.equal(yt.status, "published");
  assert.equal(yt.externalId, "yt1");

  const ttEnv = {
    SOCIAL_ENABLED: "1",
    SOCIAL_TEST_MODE: "0",
    SOCIAL_TIKTOK_ENABLED: "1",
    TIKTOK_CLIENT_KEY: "test-client-key",
    TIKTOK_CLIENT_SECRET: "test-client-secret",
    TIKTOK_ACCESS_TOKEN: "test-access-token",
  };
  const tt = await publishPost(
    "tiktok",
    { caption: "Reel", mediaUrl: "https://example.com/reel.mp4" },
    ttEnv,
    async () => new Response(JSON.stringify({ data: { publish_id: "tt1" }, error: { code: "ok" } }), { status: 200 }),
  );
  assert.equal(tt.status, "published");
  assert.equal(tt.externalId, "tt1");

  const liEnv = {
    SOCIAL_ENABLED: "1",
    SOCIAL_TEST_MODE: "0",
    SOCIAL_LINKEDIN_ENABLED: "1",
    LINKEDIN_ORGANIZATION_ID: "1234567890",
    LINKEDIN_ACCESS_TOKEN: "test-linkedin-token",
  };
  const li = await publishPost(
    "linkedin",
    { caption: "hello" },
    liEnv,
    async () => new Response("{}", { status: 201, headers: { "x-restli-id": "li1" } }),
  );
  assert.equal(li.status, "published");
  assert.equal(li.externalId, "li1");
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
