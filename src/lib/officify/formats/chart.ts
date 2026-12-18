import { seriesColor } from './deck';
import type { ChartData } from './model';

/** Chart drawn as simple primitives (local coordinates). The editor renders them as SVG and the
 *  .pptx exporter turns them into native shapes, so both look the same. */
export type Prim =
	| { k: 'rect'; x: number; y: number; w: number; h: number; fill: string; radius?: boolean }
	| { k: 'ellipse'; x: number; y: number; w: number; h: number; fill: string }
	| { k: 'pie'; cx: number; cy: number; r: number; a0: number; a1: number; fill: string }
	| { k: 'seg'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
	| { k: 'text'; x: number; y: number; w: number; h: number; text: string; size: number; color: string; bold?: boolean; align: 'l' | 'c' | 'r' };

const niceMax = (v: number) => {
	const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1e-9))));
	const f = v / p;

	return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));

export function chartPrims(c: ChartData, accent: string, w: number, h: number): Prim[] {
	const out: Prim[] = [];
	const col = (i: number) => seriesColor(accent, i);
	const titleH = c.title ? 34 : 0;

	if (c.title) out.push({ align: 'l', bold: true, color: '333333', h: 30, k: 'text', size: 16, text: c.title, w, x: 0, y: 0 });

	if (c.kind === 'pie' || c.kind === 'donut') {
		const vals = (c.series[0]?.values ?? []).map((v) => Math.max(0, v));
		const sum = vals.reduce((a, b) => a + b, 0) || 1;
		const ph = h - titleH;
		const r = Math.max(10, Math.min(ph, w * 0.55) / 2 - 4);
		const cx = r + 8, cy = titleH + ph / 2;

		let a = 270;

		vals.forEach((v, i) => {
			const sweep = (v / sum) * 360;

			if (sweep > 0.05) out.push({ a0: a, a1: a + Math.min(sweep, 359.99), cx, cy, fill: col(i), k: 'pie', r });

			a += sweep;
		});

		if (c.kind === 'donut') out.push({ fill: 'FFFFFF', h: r * 1.1, k: 'ellipse', w: r * 1.1, x: cx - r * 0.55, y: cy - r * 0.55 });

		const lx = cx * 2 + 28;

		vals.forEach((v, i) => {
			const ly = cy - (vals.length * 28) / 2 + i * 28;

			out.push({ fill: col(i), h: 14, k: 'rect', radius: true, w: 14, x: lx, y: ly + 4 });
			out.push({ align: 'l', color: '333333', h: 22, k: 'text', size: 13, text: `${c.labels[i] ?? ''}  ${Math.round((v / sum) * 100)}%`, w: Math.max(40, w - lx - 24), x: lx + 24, y: ly });
		});

		return out;
	}

	const multi = c.series.length > 1;
	const nCat = Math.max(1, c.labels.length), nSer = Math.max(1, c.series.length);
	const max = niceMax(Math.max(1, ...c.series.flatMap((s) => s.values)));

	if (multi)
		c.series.forEach((s, i) => {
			const lx = i * 130;

			out.push({ fill: col(i), h: 12, k: 'rect', radius: true, w: 12, x: lx, y: titleH + 4 });
			out.push({ align: 'l', color: '444444', h: 20, k: 'text', size: 11, text: s.name, w: 108, x: lx + 18, y: titleH });
		});

	const top = titleH + (multi ? 26 : 6);

	if (c.kind === 'hbar') {
		const B = 22, L = 90, ph = h - top - B, pw = w - L - 10, slot = ph / nCat;

		for (let g = 0; g <= 4; g++) {
			const gx = L + (pw * g) / 4;

			out.push({ fill: 'D5DAE0', h: ph, k: 'rect', w: 0.8, x: gx, y: top });
			out.push({ align: 'c', color: '777777', h: 16, k: 'text', size: 10, text: fmt((max * g) / 4), w: 48, x: gx - 24, y: top + ph + 3 });
		}
		c.labels.forEach((lab, ci) => {
			out.push({ align: 'r', color: '555555', h: slot, k: 'text', size: 11, text: lab, w: L - 8, x: 0, y: top + ci * slot });
			const bh = Math.min(34, (slot * 0.7) / nSer);

			c.series.forEach((s, si) => {
				const v = Math.max(0, s.values[ci] ?? 0);

				out.push({ fill: col(si), h: bh - 3, k: 'rect', radius: true, w: Math.max(2, (pw * v) / max), x: L, y: top + ci * slot + (slot - bh * nSer) / 2 + si * bh });
			});
		});

		return out;
	}

	const B = 26, L = 44, ph = h - top - B, pw = w - L - 8, slot = pw / nCat;

	for (let g = 0; g <= 4; g++) {
		const gy = top + ph - (ph * g) / 4;

		out.push({ fill: 'D5DAE0', h: 0.8, k: 'rect', w: pw, x: L, y: gy });
		out.push({ align: 'r', color: '777777', h: 18, k: 'text', size: 10, text: fmt((max * g) / 4), w: L - 6, x: 0, y: gy - 9 });
	}
	c.labels.forEach((lab, ci) => {
		out.push({ align: 'c', color: '555555', h: 20, k: 'text', size: 11, text: lab, w: slot, x: L + ci * slot, y: top + ph + 4 });
	});

	if (c.kind === 'bar') {
		const bw = Math.min(60, (slot * 0.7) / nSer);

		c.labels.forEach((_, ci) =>
			c.series.forEach((s, si) => {
				const v = Math.max(0, s.values[ci] ?? 0), bh = (ph * v) / max;

				out.push({ fill: col(si), h: bh, k: 'rect', radius: true, w: Math.max(2, bw - 3), x: L + ci * slot + (slot - bw * nSer) / 2 + si * bw, y: top + ph - bh });
			})
		);

		return out;
	}

	// line
	c.series.forEach((s, si) => {
		const pts = c.labels.map((_, ci) => ({ x: L + slot * (ci + 0.5), y: top + ph - (ph * Math.max(0, s.values[ci] ?? 0)) / max }));

		pts.slice(1).forEach((p, i) => out.push({ color: col(si), k: 'seg', width: 3, x1: pts[i].x, x2: p.x, y1: pts[i].y, y2: p.y }));
		pts.forEach((p) => out.push({ fill: col(si), h: 10, k: 'ellipse', w: 10, x: p.x - 5, y: p.y - 5 }));
	});

	return out;
}
