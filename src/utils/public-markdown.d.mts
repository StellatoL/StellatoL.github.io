export interface PublicMarkdownOptions {
	postSlugs: ReadonlySet<string>;
	resourcePaths: ReadonlySet<string>;
	deniedPaths?: ReadonlySet<string>;
	site?: string;
}
export const DEFAULT_SITE: string;
export function publicationTarget(
	value: string,
	sourceSlug?: string,
	site?: string,
	deniedPaths?: ReadonlySet<string>,
): { kind: "post" | "resource"; value: string } | null;
export function isPublicUrl(
	value: string,
	sourceSlug: string,
	options: PublicMarkdownOptions,
): boolean;
export function hasBlockedResourceAttribute(
	name: string,
	value: string,
	sourceSlug: string,
	options: PublicMarkdownOptions,
): boolean;
export function collectPostLinks(
	body: string,
	sourceSlug: string,
	publicSlugs: ReadonlySet<string>,
	site?: string,
): string[];
export function filterPublicHtml(
	html: string,
	sourceSlug: string,
	options: PublicMarkdownOptions,
): string;
export function filterPublicMarkdown(
	body: string,
	sourceSlug: string,
	options: PublicMarkdownOptions,
): string;
