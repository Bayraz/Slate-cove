import fs from "node:fs";
import path from "node:path";
import { POSTS } from "@/lib/blog";
import { SITE, canonicalUrl } from "@/lib/seo";

// Served as a static file by `output: "export"`, like feed.xml.
export const dynamic = "force-static";

/**
 * An RSS feed whose items are the LinkedIn versions of the posts, not the
 * blog descriptions.
 *
 * Point Buffer, Zapier or Make at this feed and have it post each new item to
 * the Slate & Cove LinkedIn Company Page. The description of each item is the
 * finished post text, hook first and call to action last, already inside
 * LinkedIn's 3,000 character limit, so the tool only has to pass it through.
 *
 * Posts with no LinkedIn version yet are left out rather than falling back to
 * the plain blog description, so nothing goes to LinkedIn without a hook and
 * contact details.
 *
 * The versions are written by scripts/write-linkedin.mjs into content/linkedin.
 */

const DIR = path.join(process.cwd(), "content", "linkedin");

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const rfc822 = (iso: string) => new Date(`${iso}T09:00:00Z`).toUTCString();

function versions() {
  return POSTS.flatMap((post) => {
    const file = path.join(DIR, `${post.slug}.txt`);
    if (!fs.existsSync(file)) return [];
    return [{ post, text: fs.readFileSync(file, "utf8").trim() }];
  });
}

function body() {
  const items = versions()
    .map(({ post, text }) => {
      const url = canonicalUrl(`/blog/${post.slug}`);
      return `    <item>
      <title>${escape(post.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="false">linkedin-${post.slug}</guid>
      <pubDate>${rfc822(post.updated ?? post.date)}</pubDate>
      <description>${escape(text)}</description>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(SITE.name)}: LinkedIn posts</title>
    <link>${SITE.url}/blog/</link>
    <atom:link href="${SITE.url}/linkedin-feed.xml" rel="self" type="application/rss+xml" />
    <description>LinkedIn-ready versions of the Slate &amp; Cove blog, for posting to the company page.</description>
    <language>en-GB</language>
${items}
  </channel>
</rss>
`;
}

export function GET() {
  return new Response(body(), {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
}
