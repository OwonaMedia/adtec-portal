"use server";

import { redirect } from "next/navigation";
import { audit, currentUser } from "@/lib/session";
import { blockReel, retryReel } from "@/lib/reels-service";
import { refreshSiteTopics } from "@/lib/topic-refresh";
import {
  addTopic, blockSocialPost, republishBlog, reopenTopic, retrySocialPost, unpublishBlog,
} from "@/lib/social-service";

async function editor() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "owner") redirect("/content");
  return user;
}

function back(code: string, tab?: string): never {
  const query = tab ? `tab=${tab}&m=` : "m=";
  redirect(`/content?${query}${encodeURIComponent(code)}`);
}

export async function createTopic(form: FormData) {
  const user = await editor();
  const code = await addTopic({
    title: String(form.get("title") ?? ""),
    brief: String(form.get("brief") ?? ""),
    category: String(form.get("category") ?? ""),
  });
  if (code === "saved") await audit(user.id, "content_topic", String(form.get("category") ?? ""));
  back(code);
}

export async function reloadTopics() {
  const user = await editor();
  const result = await refreshSiteTopics(process.env, { force: true });
  if (result.llm === "not_configured") back("no-llm");
  if (result.llm === "ready" || result.llm === "fresh" || result.llm === "invalid") {
    await audit(user.id, "topics_reloaded", String(result.inserted));
  }
  back(result.llm === "ready" ? "refreshed" : result.llm);
}

export async function retryTopic(form: FormData) {
  const user = await editor();
  const code = await reopenTopic(String(form.get("id") ?? ""));
  if (code === "saved") await audit(user.id, "content_topic_retry", String(form.get("id") ?? ""));
  back(code);
}

export async function blockPost(form: FormData) {
  const user = await editor();
  const id = String(form.get("id") ?? "");
  const code = await blockSocialPost(id);
  if (code === "blocked") await audit(user.id, "social_blocked", id);
  back(code);
}

export async function retryPost(form: FormData) {
  const user = await editor();
  const id = String(form.get("id") ?? "");
  const code = await retrySocialPost(id);
  if (code === "gated" || code === "rejected") await audit(user.id, "social_retry", id);
  back(code);
}

export async function blockArticle(form: FormData) {
  const user = await editor();
  const id = String(form.get("id") ?? "");
  const code = await unpublishBlog(id);
  if (code === "draft") await audit(user.id, "blog_unpublished", id);
  back(code);
}

export async function blockReelPost(form: FormData) {
  const user = await editor();
  const id = String(form.get("id") ?? "");
  const code = await blockReel(id);
  if (code === "blocked") await audit(user.id, "reel_blocked", id);
  back(code, "reels");
}

export async function retryReelPost(form: FormData) {
  const user = await editor();
  const id = String(form.get("id") ?? "");
  const code = await retryReel(id);
  if (code === "planned" || code === "gated" || code === "rejected") await audit(user.id, "reel_retry", id);
  back(code, "reels");
}

export async function retryArticle(form: FormData) {
  const user = await editor();
  const id = String(form.get("id") ?? "");
  const code = await republishBlog(id);
  if (code === "published" || code === "rejected") await audit(user.id, "blog_retry", id);
  back(code);
}
