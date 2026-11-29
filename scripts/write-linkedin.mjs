/**
 * Writes a LinkedIn version of each blog post, for the Slate & Cove Company
 * Page.
 *
 * Run by .github/workflows/weekly-post.yml straight after a post is written,
 * and runnable by hand. For every post in content/blog that has no matching
 * file in content/linkedin, it asks Claude for the hook and the body, then
 * adds the call to action itself, so the contact details are never left to the
 * model and can never be reworded or invented.
 *
 * LinkedIn caps a Company Page post at 3,000 characters. The body is asked to
 * stay short, the fixed footer is added, and the whole thing is checked to fit
 * with room to spare. A version that does not fit is rejected, not truncated,
 * because a post cut off mid-sentence is worse than no post.
 *
 * By default only the newest post is handled, so switching this on does not
 * produce a backlog. Set LINKEDIN_BACKFILL=true to do every post that is
 * missing one.
 *
 * Requires: ANTHROPIC_API_KEY in the environment.
 * Set LINKEDIN_DRY_RUN=true to print what would be asked without calling the API.
 */

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const MODEL = process.env.POST_MODEL || "claude-sonnet-5";
const ROOT = process.cwd();
const BLOG_DIR = path.join(ROOT, "content", "blog");
const OUT_DIR = path.join(ROOT, "content", "linkedin");

const SITE_URL = "https://www.slateandcove.com";
const EMAIL = "info@slateandcove.com";
const PHONE = "+44 7484 646008";
const APPRAISAL_URL = `${SITE_URL}/submit-property/`;
const HASHTAGS = "#ShortLets #LondonProperty #Airbnb #Landlords";

/** LinkedIn's limit is 3,000. Stay well under it so nothing is ever clipped. */
const HARD_LIMIT = 2900;
/** Only the first few lines show before "see more", so the hook must fit there. */
const HOOK_LIMIT = 200;

const ALLOWED_PERCENTAGES = new Set(["15%", "18%"]);

const fail = (message) => {
  console.error(`\nwrite-linkedin: ${message}\n`);
  process.exit(1);
};

/** The fixed footer: what to do next, and how. Built here, never by the model. */
export function footer(postUrl) {
  return [
    `Read the full guide: ${postUrl}`,
    "",
    "Own a flat in London and wondering what it could earn as a short let?",
    `Get a free, no-obligation appraisal: ${APPRAISAL_URL}`,
    `Or message us here, email ${EMAIL} or call ${PHONE}.`,
    "",
    HASHTAGS,
  ].join("\n");
}

/** Returns a list of problems. Empty means the post is safe to publish. */
export function check(body, full) {
  const problems = [];
  const hook = body.split("\n")[0] ?? "";
  if (!hook.trim()) problems.push("the first line (the hook) is empty");
  if (hook.length > HOOK_LIMIT) {
    problems.push(`the hook is ${hook.length} characters, over ${HOOK_LIMIT}, so it would be cut off before "see more"`);
  }
  if (full.length > HARD_LIMIT) {
    problems.push(`the post is ${full.length} characters, over the ${HARD_LIMIT} limit`);
  }
  if (full.includes("—")) problems.push("it contains an em dash, which the house rules forbid");
  const invented = (body.match(/\d+(?:\.\d+)?%/g) ?? []).filter((p) => !ALLOWED_PERCENTAGES.has(p));
  if (invented.length) problems.push(`it states percentages that are not the site's own: ${[...new Set(invented)].join(", ")}`);
  const amounts = body.match(/£\s?[\d,]+(?:\.\d+)?/g) ?? [];
  if (amounts.length) problems.push(`it states currency amounts: ${[...new Set(amounts)].join(", ")}`);
  if (/https?:\/\//.test(body)) problems.push("the body contains a link; links are added only in the footer");
  if (/#\w+/.test(body)) problems.push("the body contains hashtags; they are added only in the footer");
  return problems;
}

function promptFor(post) {
  return `You write LinkedIn posts for Slate & Cove, a London short-let and Airbnb management company. The readers are landlords who own property in London and are deciding whether to let it short-term.

Turn the blog post below into a LinkedIn post. A fixed call to action, link and hashtags are added after your text, so do not write any of those.

Rules:
- The FIRST LINE is the hook. One sentence, under ${HOOK_LIMIT} characters, that makes a landlord stop scrolling: a sharp question, a surprising and TRUE point from the post, or a common mistake. No emoji, no "Did you know". It must stand alone, because only the first lines show before "see more".
- Then a blank line, then short paragraphs of one to three sentences, separated by blank lines. LinkedIn readers scan.
- Give the real answer and the three or four points that matter most from the post. Someone who reads only this should learn something useful, and want the full guide for the detail.
- The whole of your text must be under 2,200 characters.
- British spelling, plain short sentences, no marketing language. Be willing to say when a short let is the wrong answer.
- Never state a statistic, fee, fine, threshold or date that is not in the blog post below. The only figures you may state are 15% and 18% (our management fees) and the 90-night London limit. Do not write any £ amounts.
- No em dashes. No links. No hashtags. No emoji.
- Do not say "link in comments" or "see below".

Output ONLY the post text, starting with the hook line. No preamble, no code fences, no quotation marks around it.

=== BLOG POST ===
Title: ${post.title}
Summary points:
${post.summary.map((s) => `- ${s}`).join("\n")}

${post.content}`;
}

async function generate(post) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1500,
      messages: [{ role: "user", content: promptFor(post) }],
    }),
  });
  if (!response.ok) fail(`the Anthropic API returned ${response.status}.\n${await response.text()}`);
  const payload = await response.json();
  return (payload.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

async function main() {
  const dry = process.env.LINKEDIN_DRY_RUN === "true";
  if (!dry && !process.env.ANTHROPIC_API_KEY) fail("ANTHROPIC_API_KEY is not set.");

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const posts = fs
    .readdirSync(BLOG_DIR)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .map((file) => {
      const { data, content } = matter(fs.readFileSync(path.join(BLOG_DIR, file), "utf8"));
      const date = data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date);
      return {
        slug: file.replace(/\.md$/, ""),
        title: String(data.title),
        date,
        summary: Array.isArray(data.summary) ? data.summary.map(String) : [],
        content: content.trim(),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const candidates = process.env.LINKEDIN_BACKFILL === "true" ? posts : posts.slice(0, 1);
  const todo = candidates.filter((p) => !fs.existsSync(path.join(OUT_DIR, `${p.slug}.txt`)));

  if (!todo.length) {
    console.log("write-linkedin: nothing to do, the newest post already has a LinkedIn version.");
    return;
  }

  for (const post of todo) {
    if (dry) {
      console.log(`write-linkedin: [dry run] would write a LinkedIn version of ${post.slug}`);
      continue;
    }
    console.log(`write-linkedin: writing ${post.slug}...`);
    const body = (await generate(post)).replace(/^["“]|["”]$/g, "").trim();
    const full = `${body}\n\n${footer(`${SITE_URL}/blog/${post.slug}/`)}`;
    const problems = check(body, full);
    if (problems.length) {
      fail(`${post.slug}: ${problems.join("; ")}. Nothing has been written for it.`);
    }
    fs.writeFileSync(path.join(OUT_DIR, `${post.slug}.txt`), `${full}\n`);
    console.log(`write-linkedin: wrote content/linkedin/${post.slug}.txt (${full.length} characters)`);
  }
}

// Only run when executed directly, so the checks can be imported and tested.
if (import.meta.url === `file://${process.argv[1]}`) await main();
