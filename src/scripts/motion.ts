// Cursor crosshair, parallax, tilt and scroll-linked effects.
// Everything is driven by data attributes so pages stay plain markup:
//   data-parallax="0.12"   drift vertically as the element passes the viewport centre
//   data-parallax-max="80" clamp that drift (px)
//   data-mouse="24"        follow the pointer by up to N px
//   data-tilt              rotate in 3D toward the pointer
//   data-magnetic          lean toward the pointer while hovered
//   data-progress          width tracks how far the page has been read
//   data-cursor="crosshair" area where the cursor is the x/y crosshair; elsewhere it is a dot
//   data-cursor-invert     blue areas where the dot turns white
//   data-cursor-plain      white elements inside those areas, where it turns blue again

//
// The site uses Astro's <ClientRouter />, so this module runs once per visit, not once per page.
// Window-level listeners and the cursor (persisted markup in Site.astro) are set up once; anything
// that points at page content is built in mount() on astro:page-load and torn down in unmount()
// before the next page is swapped in.

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const customCursor = finePointer && !reduceMotion;

interface Layer {
	el: HTMLElement;
	parallax: number;
	max: number;
	mouse: number;
	tilt: boolean;
	offsetY: number;
}

// Per-page state, rebuilt on every page load.
let layers: Layer[] = [];
let progressBars: HTMLElement[] = [];
let pageAbort: AbortController | null = null;
let tocObserver: IntersectionObserver | null = null;

const pointer = { x: -100, y: -100, px: 0, py: 0 };
let frameId = 0;

function frame() {
	frameId = 0;
	const vh = window.innerHeight;

	if (!reduceMotion) {
		for (const layer of layers) {
			// Measure without the drift we applied last frame, so the effect never feeds back on itself.
			const rect = layer.el.getBoundingClientRect();
			const centre = rect.top - layer.offsetY + rect.height / 2;
			// Rest where the element sits with the page at the top, or at the viewport centre for anything
			// further down, so nothing starts out of place.
			const anchor = Math.min(vh / 2, centre + window.scrollY);
			const drift = layer.parallax ? Math.max(-layer.max, Math.min(layer.max, (anchor - centre) * -layer.parallax)) : 0;
			layer.offsetY = drift;
			const mx = pointer.px * layer.mouse;
			const my = pointer.py * layer.mouse;
			const tilt = layer.tilt ? ` rotateX(${(pointer.py * -10).toFixed(2)}deg) rotateY(${(pointer.px * 14).toFixed(2)}deg)` : '';
			layer.el.style.transform = `translate3d(${mx.toFixed(1)}px, ${(drift + my).toFixed(1)}px, 0)${tilt}`;
		}
	}

	if (progressBars.length) {
		const max = Math.max(1, document.documentElement.scrollHeight - vh);
		const pct = Math.min(100, (window.scrollY / max) * 100);
		for (const bar of progressBars) bar.style.width = `${pct}%`;
	}
}

function queue() {
	if (frameId) return;
	frameId = requestAnimationFrame(frame);
}

window.addEventListener('scroll', queue, { passive: true });
window.addEventListener('resize', queue);
document.fonts?.ready.then(queue);

// Cursor. Its elements live in Site.astro under transition:persist, so the same nodes survive every
// navigation; only the body classes (which the swap resets) are re-applied per page.
const cursor = {
	visible: false,
	frameId: 0,
	target: null as EventTarget | null,
	bodyClasses: new Set<string>(),
};

function setBodyClass(name: string, on: boolean) {
	if (on) cursor.bodyClasses.add(name);
	else cursor.bodyClasses.delete(name);
	document.body.classList.toggle(name, on);
}

const cursorEl = (selector: string) => document.querySelector<HTMLElement>(`.cursor ${selector}`);

const linkArrow = (link: HTMLElement) => {
	const href = link.getAttribute('href') ?? '';
	if (href.startsWith('#')) return '↓';
	if (href.startsWith('mailto:') || (/^https?:\/\//.test(href) && !href.includes(location.hostname))) return '↗';
	return '→';
};

function drawCursor() {
	cursor.frameId = 0;
	const x = cursorEl('.cursor-x');
	const y = cursorEl('.cursor-y');
	const chip = cursorEl('.cursor-chip');
	const dot = cursorEl('.cursor-dot');
	if (!x || !y || !chip || !dot) return;

	const el = cursor.target instanceof Element && cursor.target.isConnected ? cursor.target : null;
	const crosshair = !!el?.closest('[data-cursor="crosshair"]');
	const link = el?.closest<HTMLElement>('a, button') ?? null;

	setBodyClass('cursor-crosshair', crosshair);
	setBodyClass('cursor-dot-mode', !crosshair);

	if (crosshair) {
		x.style.transform = `translate3d(0, ${pointer.y}px, 0)`;
		y.style.transform = `translate3d(${pointer.x}px, 0, 0)`;
		chip.style.transform = `translate3d(${pointer.x + 14}px, ${pointer.y + 14}px, 0)`;
		chip.textContent = `x ${Math.round(pointer.x)} · y ${Math.round(pointer.y + window.scrollY)}`;
		return;
	}

	dot.style.transform = `translate3d(${pointer.x}px, ${pointer.y}px, 0)`;
	dot.classList.toggle('is-link', !!link);
	if (link) dot.firstElementChild!.textContent = linkArrow(link);
	// The nearest marker wins, so a white button inside a blue area gets the blue dot back.
	const surface = el?.closest('[data-cursor-invert], [data-cursor-plain]');
	setBodyClass('cursor-invert', !!surface?.hasAttribute('data-cursor-invert'));
}

function queueCursor() {
	if (!cursor.frameId) cursor.frameId = requestAnimationFrame(drawCursor);
}

// Re-read what is under a pointer that has not moved (after scrolling, or a new page swapped in).
function retarget() {
	if (!cursor.visible) return;
	cursor.target = document.elementFromPoint(pointer.x, pointer.y);
	queueCursor();
}

if (customCursor) {
	setBodyClass('has-custom-cursor', true);

	window.addEventListener(
		'pointermove',
		(event) => {
			if (event.pointerType !== 'mouse') return;
			pointer.x = event.clientX;
			pointer.y = event.clientY;
			pointer.px = event.clientX / window.innerWidth - 0.5;
			pointer.py = event.clientY / window.innerHeight - 0.5;
			cursor.target = event.target;
			cursor.visible = true;
			setBodyClass('has-cursor', true);
			queueCursor();
			queue();
		},
		{ passive: true },
	);
	document.documentElement.addEventListener('pointerleave', () => {
		cursor.visible = false;
		setBodyClass('has-cursor', false);
	});
	window.addEventListener('pointerdown', () => cursorEl('.cursor-dot')?.classList.add('is-pressed'));
	window.addEventListener('pointerup', () => cursorEl('.cursor-dot')?.classList.remove('is-pressed'));
	// Scrolling moves new content under a still pointer, so re-check what it is over.
	window.addEventListener('scroll', retarget, { passive: true });

	// The swap replaces <body>, dropping its classes; put the cursor state back before the first paint.
	document.addEventListener('astro:after-swap', () => {
		for (const name of cursor.bodyClasses) document.body.classList.add(name);
		cursorEl('.cursor-dot')?.classList.remove('is-pressed');
	});
}

function mount() {
	unmount();
	pageAbort = new AbortController();
	const { signal } = pageAbort;

	layers = [...document.querySelectorAll<HTMLElement>('[data-parallax], [data-mouse], [data-tilt]')].map((el) => ({
		el,
		parallax: Number(el.dataset.parallax ?? 0),
		max: Number(el.dataset.parallaxMax ?? Infinity),
		mouse: Number(el.dataset.mouse ?? 0),
		tilt: el.hasAttribute('data-tilt'),
		offsetY: 0,
	}));
	progressBars = [...document.querySelectorAll<HTMLElement>('[data-progress]')];
	queue();

	if (customCursor) {
		for (const el of document.querySelectorAll<HTMLElement>('[data-magnetic]')) {
			el.addEventListener(
				'pointermove',
				(event) => {
					const rect = el.getBoundingClientRect();
					const dx = ((event.clientX - rect.left) / rect.width - 0.5) * 16;
					const dy = ((event.clientY - rect.top) / rect.height - 0.5) * 12;
					el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
				},
				{ signal },
			);
			el.addEventListener('pointerleave', () => (el.style.transform = ''), { signal });
		}
		retarget();
	}

	// Highlight the "On this page" link for the section being read.
	const tocLinks = [...document.querySelectorAll<HTMLAnchorElement>('[data-toc] a')];
	if (tocLinks.length && 'IntersectionObserver' in window) {
		const byId = new Map(tocLinks.map((link) => [decodeURIComponent(link.hash.slice(1)), link]));
		tocObserver = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue;
					for (const link of tocLinks) link.classList.toggle('is-active', link === byId.get(entry.target.id));
				}
			},
			{ rootMargin: '-20% 0px -70% 0px' },
		);
		for (const id of byId.keys()) {
			const heading = document.getElementById(id);
			if (heading) tocObserver.observe(heading);
		}
	}
}

function unmount() {
	pageAbort?.abort();
	pageAbort = null;
	tocObserver?.disconnect();
	tocObserver = null;
	if (frameId) cancelAnimationFrame(frameId);
	frameId = 0;
	layers = [];
	progressBars = [];
}

// astro:page-load fires after the first load too, so this covers both cases.
document.addEventListener('astro:page-load', mount);
document.addEventListener('astro:before-swap', unmount);
