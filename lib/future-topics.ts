import type { ProposedTopic, SourceSection } from "./topic-source";

/**
 * Zukunfts-Schlagseite fuer die Themen-Auswahl (Firmin 24.12.2026):
 * Reels und Blogs der Bau-Marken sollen spürbar mehr futuristische Themen
 * mit Bezug zum eigenen Geschäft bringen – als gewichtete Beimischung
 * (etwa jeder dritte bis vierte Beitrag), nicht als Ersatz der
 * Bau-Praxis-Themen. Die Kategorie "future" existiert bereits in den
 * Mandanten-Konfigurationen (ADTEC + NHY); dieser Pool gibt dem Modell
 * die Themenfelder vor, aus denen es – immer an die echten Leistungen
 * der Firma aus den Quellen angedockt – Zukunfts-Beitraege vorschlaegt.
 *
 * Fakten-Disziplin wie überall: keine erfundenen Zahlen, keine Preise,
 * Prognosen werden als Ausblick gekennzeichnet, nicht als Tatsache.
 */

export const FUTURE_CATEGORY = "future";

export type FutureTheme = {
  key: string;
  theme: string;
  angle: string;
};

export const FUTURE_TOPIC_POOL: readonly FutureTheme[] = [
  {
    key: "3d-printed-houses",
    theme: "3D-printed houses",
    angle: "How 3D printing walls could change how fast a home goes up in Cameroon, and what still has to be done by hand.",
  },
  {
    key: "modular-building",
    theme: "Modular and prefabricated building",
    angle: "Factory-made wall and roof modules assembled on site: where modular building already works in Africa and where it does not yet.",
  },
  {
    key: "drone-surveying",
    theme: "Drones on the construction site",
    angle: "Drone surveying and photo documentation of plots and building progress before and during construction.",
  },
  {
    key: "ai-planning-bim",
    theme: "AI planning and BIM",
    angle: "Digital building models (BIM) and AI-assisted planning that catch clashes and quantity errors before the first block is laid.",
  },
  {
    key: "smart-home",
    theme: "Smart home in a new build",
    angle: "Planning smart lighting, security and energy control into a new house from the start instead of retrofitting it later.",
  },
  {
    key: "solar-storage-standard",
    theme: "Solar power and battery storage as standard",
    angle: "Why new homes in Cameroon are increasingly planned with solar panels and battery storage from day one, and what a roof must be ready for.",
  },
  {
    key: "water-recycling",
    theme: "Water recycling and rainwater systems",
    angle: "Rainwater harvesting, greywater reuse and borehole planning as part of future-proof house design.",
  },
  {
    key: "new-materials",
    theme: "New and rediscovered building materials",
    angle: "Bamboo, engineered earth blocks and improved stabilised soil blocks: how material research is changing what a durable wall is made of.",
  },
  {
    key: "climate-resilient",
    theme: "Climate-resilient building",
    angle: "Designing houses for heavier rain, hotter days and flooding: raised foundations, roof overhangs, ventilation and drainage that look ahead.",
  },
  {
    key: "african-cities-2030",
    theme: "African cities of the future",
    angle: "How fast-growing cities like Douala and Yaounde are changing what families expect from a plot, a house and a neighbourhood.",
  },
  {
    key: "digital-permits",
    theme: "Digital building permits and paperwork",
    angle: "Building files, plans and approvals moving to digital systems: what homeowners should keep digitally from the first sketch on.",
  },
  {
    key: "site-robotics",
    theme: "Robots and machines on site",
    angle: "Block-laying aids, laser levels, mechanised mixing and lifting: the machines quietly changing daily site work.",
  },
  {
    key: "building-costs-2030",
    theme: "Building in 2030: an outlook",
    angle: "An honest outlook on how materials, energy and labour in construction may develop by 2030 – clearly framed as an outlook, not a promise.",
  },
  {
    key: "energy-positive-home",
    theme: "Homes that produce their own energy",
    angle: "Passive cooling, insulation and shading that cut energy demand before any technology is added.",
  },
];

/** Anteil Zukunfts-Themen je Batch: etwa jeder dritte Beitrag, mindestens einer. */
export function futureQuota(batchSize: number, hasFutureCategory: boolean): number {
  if (!hasFutureCategory) return 0;
  if (!Number.isFinite(batchSize) || batchSize < 3) return 0;
  return Math.max(1, Math.round(batchSize / 3));
}

/**
 * Fuehrt Haupt-Batch und Zukunfts-Batch zusammen: Die Zukunfts-Quote wird
 * zuerst bis zum Kontingent gefuellt, danach der Rest des Batches – so bleibt
 * die Beimischung auch dann sichtbar, wenn das Modell im Haupt-Batch kein
 * einziges Zukunfts-Thema vorschlaegt. Gesamt nie mehr als batchSize.
 */
export function mergeTopicBatch(
  main: readonly ProposedTopic[],
  future: readonly ProposedTopic[],
  batchSize: number,
  quota: number,
): ProposedTopic[] {
  const out: ProposedTopic[] = [];
  const seen = new Set<string>();
  const push = (topic: ProposedTopic) => {
    const key = topic.title.toLowerCase();
    if (seen.has(key) || out.length >= batchSize) return;
    seen.add(key);
    out.push(topic);
  };
  for (const topic of future.slice(0, Math.max(0, quota))) push(topic);
  for (const topic of main) push(topic);
  for (const topic of future.slice(Math.max(0, quota))) push(topic);
  return out;
}

export function buildFutureTopicPrompt(
  sections: readonly SourceSection[],
  sourceKeys: readonly string[],
  count: number,
): string {
  const lines = sections.slice(0, 80).map((section) => `[${section.key}] ${section.heading}: ${section.text}`);
  const pool = FUTURE_TOPIC_POOL.map((entry) => `- ${entry.theme}: ${entry.angle}`);
  return [
    "Propose blog topics about the FUTURE of building, only for a construction firm whose real services appear in the sources below.",
    `Return one JSON object: {"topics":[{"title":"","brief":"","category":"${FUTURE_CATEGORY}","sourceKey":""}]}`,
    `Exactly ${count} topics if possible.`,
    `category must always be "${FUTURE_CATEGORY}".`,
    `sourceKey must be one of: ${sourceKeys.join(", ")} – pick the firm's service the future topic connects to.`,
    "Choose themes from this future pool and adapt each one to a service named in the sources:",
    ...pool,
    "Each title is one concrete article idea that connects a future theme to the firm's real work in Cameroon.",
    "Frame forecasts as an outlook (words like 'could', 'is beginning to', 'by 2030'), never as established fact.",
    "Do not invent statistics, prices, discounts, guarantees, reference projects, permit outcomes, or legal claims.",
    "Brief is one or two sentences for a writer. No prices.",
    "Sources:",
    ...lines,
  ].join("\n");
}
