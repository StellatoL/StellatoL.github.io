import rss from "@astrojs/rss";
import { getKnowledge, normalizePublicMarkdown } from "@utils/content-utils";
import { url } from "@utils/url-utils";
import type { APIContext } from "astro";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { siteConfig } from "@/config";

const parser = new MarkdownIt({ html: true });

function stripInvalidXmlChars(str: string): string {
	return str.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: https://www.w3.org/TR/xml/#charsets
		/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\uFDD0-\uFDEF\uFFFE\uFFFF]/g,
		"",
	);
}

export async function GET(context: APIContext) {
	const knowledge = await getKnowledge();

	return rss({
		title: siteConfig.title,
		description: siteConfig.subtitle || "No description",
		site: context.site ?? "https://stellatol.github.io",
		items: knowledge.posts.map((post) => {
			const content =
				typeof post.body === "string" ? post.body : String(post.body || "");
			const cleanedContent = stripInvalidXmlChars(
				normalizePublicMarkdown(content, post.slug, knowledge),
			);
			return {
				title: stripInvalidXmlChars(post.data.title),
				pubDate: post.data.published,
				description: stripInvalidXmlChars(post.data.description || ""),
				link: url(`/posts/${post.slug}/`),
				content: sanitizeHtml(parser.render(cleanedContent), {
					allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
					transformTags: { h1: "h2" },
				}),
			};
		}),
		customData: `<language>${siteConfig.lang}</language>`,
	});
}
