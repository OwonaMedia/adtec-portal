import postgres from "postgres";
import { db } from "./db";
import { loadSocialConfig } from "./social-config";
import { tenantIdFrom } from "./tenant";
import { completeJson, llmConfigured } from "./content-gen";
import {
  buildFutureTopicPrompt,
  FUTURE_CATEGORY,
  futureQuota,
  mergeTopicBatch,
} from "./future-topics";
import {
  buildTopicPrompt,
  DEFAULT_SITE_PAGES,
  dedupeTopics,
  diffSources,
  extractTenantSources,
  knowledgeBundle,
  shouldRefresh,
  topicsFromModel,
  type KnowledgeRow,
  type ProposedTopic,
  type SourcePage,
  type SourceSection,
} from "./topic-source";

type Sql = postgres.Sql;

export type RefreshResult = {
  ok: true;
  inserted: number;
  stale: number;
  llm: "fresh" | "not_configured" | "ready" | "invalid" | "no_database" | "off";
};

function hasDatabase(env: NodeJS.ProcessEnv): boolean {
  return Boolean((env.DATABASE_URL ?? "").trim());
}

async function loadKnowledge(sql: Sql): Promise<KnowledgeRow[]> {
  try {
    const rows = await sql`select lang, title, body from knowledge where active`;
    return rows.map((row) => ({ lang: String(row.lang), title: String(row.title), body: String(row.body) }));
  } catch {
    return [];
  }
}

export async function proposeSiteTopics(input: {
  sections: readonly SourceSection[];
  categories: readonly string[];
  batchSize: number;
  existingTitles: readonly string[];
  env: NodeJS.ProcessEnv;
}): Promise<ProposedTopic[]> {
  if (!llmConfigured(input.env)) return [];
  const sourceKeys = [...new Set(input.sections.map((section) => section.key))];
  const model = await completeJson(buildTopicPrompt(input.sections, input.categories, input.batchSize), input.env);
  const parsed = topicsFromModel(model, {
    categories: input.categories,
    sourceKeys,
    batchSize: input.batchSize,
  });
  const main = dedupeTopics(parsed, input.existingTitles);
  // Zukunfts-Schlagseite (Firmin 24.12.2026): eigener zweiter Aufruf, damit die
  // Beimischung nicht vom Zufall des Haupt-Batches abhaengt. Schlaegt der
  // Zukunfts-Aufruf fehl oder liefert nichts Gueltiges, bleibt der Haupt-Batch.
  const quota = futureQuota(input.batchSize, input.categories.includes(FUTURE_CATEGORY));
  if (!quota || !sourceKeys.length) return main;
  let future: ProposedTopic[] = [];
  try {
    const futureModel = await completeJson(buildFutureTopicPrompt(input.sections, sourceKeys, quota), input.env);
    const futureParsed = topicsFromModel(futureModel, {
      categories: [FUTURE_CATEGORY],
      sourceKeys,
      batchSize: quota,
    });
    future = dedupeTopics(futureParsed, [...input.existingTitles, ...main.map((topic) => topic.title)]);
  } catch {
    future = [];
  }
  return mergeTopicBatch(main, future, input.batchSize, quota);
}

export async function refreshSiteTopics(env: NodeJS.ProcessEnv = process.env, options: { force?: boolean } = {}): Promise<RefreshResult> {
  const tenantId = tenantIdFrom(env);
  const cfg = loadSocialConfig(tenantId);
  if (cfg.topicSource.mode !== "site") return { ok: true, inserted: 0, stale: 0, llm: "off" };
  if (!hasDatabase(env)) return { ok: true, inserted: 0, stale: 0, llm: "no_database" };
  const sql = db();
  const pages = cfg.topicSource.pages.length ? cfg.topicSource.pages : DEFAULT_SITE_PAGES;
  const sources: SourcePage[] = extractTenantSources(tenantId, process.cwd(), pages);
  const knowledge = knowledgeBundle(await loadKnowledge(sql));
  if (knowledge) sources.push(knowledge);
  const stored = await sql`select source_key, content_hash from topic_sources`;
  const diff = diffSources(
    stored.map((row) => ({ key: String(row.source_key), hash: String(row.content_hash) })),
    sources.map((source) => ({ key: source.key, hash: source.hash })),
  );
  const openRows = await sql`select count(*)::int as n from content_topics where status = 'open'`;
  const openCount = Number(openRows[0]?.n ?? 0);
  if (!shouldRefresh({ anyChange: diff.any, openCount, minOpen: cfg.topicSource.minOpen, force: options.force })) {
    return { ok: true, inserted: 0, stale: 0, llm: "fresh" };
  }

  if (!llmConfigured(env)) {
    let stale = 0;
    if (diff.removed.length) {
      const rows = await sql`update content_topics set status = 'stale', note = 'source changed'
        where status = 'open' and source = 'site' and source_key in ${sql(diff.removed)} returning id`;
      stale = rows.length;
      await sql`delete from topic_sources where source_key in ${sql(diff.removed)}`;
    }
    return { ok: true, inserted: 0, stale, llm: "not_configured" };
  }

  const staleKeys = options.force ? sources.map((source) => source.key).concat(diff.removed) : [...diff.changed, ...diff.removed];
  let stale = 0;
  if (options.force) {
    const rows = await sql`update content_topics set status = 'stale', note = 'source changed'
      where status = 'open' and source = 'site' returning id`;
    stale = rows.length;
  } else if (staleKeys.length) {
    const rows = await sql`update content_topics set status = 'stale', note = 'source changed'
      where status = 'open' and source = 'site' and source_key in ${sql(staleKeys)} returning id`;
    stale = rows.length;
  }
  if (diff.removed.length) {
    await sql`delete from topic_sources where source_key in ${sql(diff.removed)}`;
  }

  const sections = sources.flatMap((source) => source.sections);
  const existing = await sql`select title from content_topics union select title from blog_posts`;
  const proposed = await proposeSiteTopics({
    sections,
    categories: cfg.categories.map((category) => category.slug),
    batchSize: cfg.topicSource.batchSize,
    existingTitles: existing.map((row) => String(row.title)),
    env,
  });
  if (!proposed.length && llmConfigured(env)) {
    return { ok: true, inserted: 0, stale, llm: sections.length ? "invalid" : "ready" };
  }
  for (const topic of proposed) {
    await sql`insert into content_topics (title, brief, category_slug, status, source, source_key)
      values (${topic.title}, ${topic.brief}, ${topic.category}, 'open', 'site', ${topic.sourceKey})`;
  }
  for (const source of sources) {
    await sql`insert into topic_sources (source_key, content_hash, extracted_at)
      values (${source.key}, ${source.hash}, now())
      on conflict (source_key) do update set content_hash = excluded.content_hash, extracted_at = now()`;
  }
  return { ok: true, inserted: proposed.length, stale, llm: "ready" };
}
