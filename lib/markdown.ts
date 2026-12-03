function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inline(value: string): string {
  let text = escapeHtml(value);
  text = text.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, (_match, label: string, href: string) => {
    try {
      const url = new URL(href);
      if (url.protocol !== "https:") return label;
      return `<a href="${escapeHtml(url.toString())}" rel="noopener noreferrer">${label}</a>`;
    } catch {
      return label;
    }
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return text;
}

// Kleiner Markdown-Satz: Absätze, Überschriften, Listen, fette Schrift, https-Links.
export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let html = "";
  let list: string[] | null = null;
  const flush = () => {
    if (!list) return;
    html += `<ul>${list.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`;
    list = null;
  };
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      flush();
      const level = heading[1].length;
      html += `<h${level}>${inline(heading[2])}</h${level}>`;
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(trimmed);
    if (item) {
      list = list ?? [];
      list.push(item[1]);
      continue;
    }
    flush();
    html += `<p>${inline(trimmed)}</p>`;
  }
  flush();
  return html;
}

export function safeHtml(html: string): string {
  if (/<\s*script|on\w+\s*=|javascript:/i.test(html)) return `<p>${escapeHtml(html)}</p>`;
  return html;
}

export function slugify(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return slug || "post";
}
