import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Resvg } from '@resvg/resvg-js';
import type { APIRoute, GetStaticPaths } from 'astro';
import satori from 'satori';
import { formatDate, getPosts, getSiteSettings, readingTime, type PostSummary } from '../../lib/sanity';

// Per-post Open Graph card (1200x630), rendered at build time to /og/<slug>.png.

const WIDTH = 1200;
const HEIGHT = 630;

const ink = '#0a0f1f';
const blue = '#2d4bff';
const bg = '#fafafb';
const grid = '#ecedf2';
const text3 = '#4a5168';

export const getStaticPaths = (async () => {
	const posts = await getPosts();
	return posts.map((post) => ({ params: { slug: post.slug }, props: { post } }));
}) satisfies GetStaticPaths;

// Satori can't read woff2, so load the .woff files @fontsource ships.
const require = createRequire(import.meta.url);
const font = (pkg: string, file: string) => readFile(require.resolve(`@fontsource/${pkg}/files/${file}`));

let fontsPromise: Promise<Parameters<typeof satori>[1]['fonts']> | undefined;
function loadFonts() {
	fontsPromise ??= Promise.all([
		font('space-grotesk', 'space-grotesk-latin-500-normal.woff'),
		font('space-grotesk', 'space-grotesk-latin-600-normal.woff'),
		font('jetbrains-mono', 'jetbrains-mono-latin-400-normal.woff'),
	]).then(([sans500, sans600, mono400]) => [
		{ name: 'Space Grotesk', data: sans500, weight: 500, style: 'normal' },
		{ name: 'Space Grotesk', data: sans600, weight: 600, style: 'normal' },
		{ name: 'JetBrains Mono', data: mono400, weight: 400, style: 'normal' },
	]);
	return fontsPromise;
}

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string)[]): Node => ({
	type,
	props: { style: { display: 'flex', ...style }, children: children.length === 1 ? children[0] : children },
});

// Step the headline down as titles get longer so they stay within three lines.
function titleSize(title: string) {
	const length = title.length;
	if (length <= 28) return 104;
	if (length <= 48) return 88;
	if (length <= 72) return 72;
	if (length <= 110) return 60;
	return 50;
}

function card(post: PostSummary, name: string, logoMark: string) {
	const size = titleSize(post.title);
	const words = post.title.trim().split(/\s+/);
	return h(
		'div',
		{
			width: WIDTH,
			height: HEIGHT,
			flexDirection: 'column',
			backgroundColor: bg,
			backgroundImage: `linear-gradient(${grid} 1px, transparent 1px), linear-gradient(90deg, ${grid} 1px, transparent 1px)`,
			backgroundSize: '48px 48px',
			fontFamily: 'Space Grotesk',
			color: ink,
		},
		h(
			'div',
			{ flex: 1, flexDirection: 'column', justifyContent: 'space-between', padding: '64px 72px 56px' },
			// Logo row
			h(
				'div',
				{ alignItems: 'center', justifyContent: 'space-between' },
				h(
					'div',
					{ alignItems: 'center', gap: 18 },
					h(
						'div',
						{
							width: 56,
							height: 56,
							borderRadius: 14,
							backgroundColor: ink,
							color: '#fff',
							alignItems: 'center',
							justifyContent: 'center',
							fontFamily: 'JetBrains Mono',
							fontSize: 24,
						},
						logoMark,
					),
					h('div', { fontSize: 30, fontWeight: 600, letterSpacing: '-0.01em' }, name),
				),
				h('div', { fontFamily: 'JetBrains Mono', fontSize: 22, color: blue }, '// writing'),
			),
			// Title: one flex item per word so the blue caret stays glued to the last word when it wraps.
			h(
				'div',
				{ flexWrap: 'wrap', columnGap: size * 0.24, maxWidth: 1056, fontSize: size, fontWeight: 600, lineHeight: 1.02, letterSpacing: '-0.04em' },
				...words.map((word, index) =>
					index === words.length - 1 ? h('div', {}, word, h('span', { color: blue }, '_')) : h('div', {}, word),
				),
			),
			// Meta row
			h(
				'div',
				{ alignItems: 'center', justifyContent: 'space-between', fontFamily: 'JetBrains Mono', fontSize: 24, color: text3 },
				h(
					'div',
					{ alignItems: 'center', gap: 16 },
					h('div', { width: 12, height: 12, borderRadius: 6, backgroundColor: blue }),
					`${formatDate(post.publishedAt)} · ${readingTime(post.wordCount)}`,
				),
				h('div', {}, 'markstenquist.com'),
			),
		),
		h('div', { height: 14, backgroundColor: blue }),
	);
}

export const GET: APIRoute<{ post: PostSummary }> = async ({ props }) => {
	const [fonts, settings] = await Promise.all([loadFonts(), getSiteSettings()]);
	const svg = await satori(card(props.post, settings.name, settings.logoMark ?? 'm_') as never, { width: WIDTH, height: HEIGHT, fonts });
	const png = new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH } }).render().asPng();
	return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
