// Everything outside XML 1.0's `Char` production, lone surrogates included.
const ILLEGAL = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

const ENTITIES: [RegExp, string][] = [
	[/&/g, "&amp;"],
	[/</g, "&lt;"],
	[/>/g, "&gt;"],
	[/"/g, "&quot;"],
	[/'/g, "&apos;"],
];

/** Safe as element text or as a quoted attribute value. */
export function xml_escape(value: string): string {
	return ENTITIES.reduce((text, [match, entity]) => text.replace(match, entity), value.replace(ILLEGAL, ""));
}

const element = (name: string, text: string): string => `<${name}>${xml_escape(text)}</${name}>`;

const document_of = (root: string): string => `<?xml version="1.0" encoding="UTF-8"?>\n${root}\n`;

export type RssChannel = { title: string; link: string; description: string; self: string };

export type RssItem = {
	title: string;
	/** Also the permanent GUID. */
	url: string;
	published_at: string;
	description: string;
	html: string;
};

const rss_item = (item: RssItem): string =>
	[
		"<item>",
		element("title", item.title),
		element("link", item.url),
		`<guid isPermaLink="true">${xml_escape(item.url)}</guid>`,
		element("pubDate", new Date(item.published_at).toUTCString()),
		element("description", item.description),
		element("content:encoded", item.html),
		"</item>",
	].join("\n");

export function rss_xml(channel: RssChannel, items: RssItem[]): string {
	return document_of(
		[
			'<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">',
			"<channel>",
			element("title", channel.title),
			element("link", channel.link),
			element("description", channel.description),
			`<atom:link href="${xml_escape(channel.self)}" rel="self" type="application/rss+xml" />`,
			...items.map(rss_item),
			"</channel>",
			"</rss>",
		].join("\n"),
	);
}

export function sitemap_xml(urls: string[]): string {
	return document_of(
		[
			'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
			...urls.map((url) => `<url>${element("loc", url)}</url>`),
			"</urlset>",
		].join("\n"),
	);
}

const LINKING_TAG = /<(?:a|img)\s(?:[^>"]|"[^"]*")*>/g;
const LINK_ATTRIBUTE = /(\s(?:href|src)=")([^"]*)(")/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function absolute_url(value: string, base: string): string {
	if (SCHEME.test(value)) return value;
	const url = value.replace(/&(?:amp|#x26|#38);/g, "&");
	return URL.canParse(url, base) ? new URL(url, base).toString().replace(/&/g, "&amp;") : value;
}

/** Resolves the relative links and images of rendered markdown: a feed reader has no page to resolve them against. */
export function absolute_links(html: string, base: string): string {
	return html.replace(LINKING_TAG, (tag) =>
		tag.replace(
			LINK_ATTRIBUTE,
			(_, open: string, value: string, close: string) => `${open}${absolute_url(value, base)}${close}`,
		),
	);
}
