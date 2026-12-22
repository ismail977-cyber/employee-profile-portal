// Pure SVG charts for the Sales Analytics Dashboard — no external chart
// library. Colours use the portal's theme variables (var(--accent),
// var(--border), var(--text-muted)) so charts adapt to Light / Dark /
// Blue / Brand. Donut segment colours are fixed semantic colours that
// read well on every theme.

export function shortDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const ACCENT = 'var(--accent)';
const GRID = 'var(--border)';
const MUTED = 'var(--text-muted)';

export interface ChartPoint {
  label: string;
  value: number | null;
  /** Optional extra note shown in the hover tooltip after the value. */
  note?: string;
  /** Optional bar colour (BarChart); defaults to the theme accent. */
  color?: string;
}

function niceMax(values: (number | null)[]): number {
  const max = Math.max(0, ...values.map((v) => v ?? 0));
  if (max <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(max)));
  const norm = max / pow;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * pow;
}

/** Small trend line for KPI cards. Null values break the line. */
export function Sparkline({ values, height = 44 }: { values: (number | null)[]; height?: number }) {
  const W = 200;
  const H = height;
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return <div style={{ height: H }} className="flex items-center text-xs text-slate-400">No data</div>;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const px = (i: number) => (i / Math.max(values.length - 1, 1)) * (W - 4) + 2;
  const py = (v: number) => H - 4 - ((v - min) / span) * (H - 10);
  // Build one path per run of non-null values.
  const segments: string[] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length === 0) return;
    segments.push(run.map((i, j) => `${j === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(values[i]!).toFixed(1)}`).join(' '));
    run = [];
  };
  values.forEach((v, i) => {
    if (v === null) flush();
    else run.push(i);
  });
  flush();
  const lastIdx = values.map((v, i) => (v === null ? -1 : i)).reduce((a, b) => Math.max(a, b), -1);
  const area = segments.length > 0 ? `${segments[0]} L${px(lastIdx).toFixed(1)},${H} L${px(values.findIndex((v) => v !== null))},${H} Z` : '';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Trend sparkline">
      {area && <path d={area} fill={ACCENT} opacity={0.1} />}
      {segments.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={ACCENT} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {lastIdx >= 0 && values[lastIdx] !== null && (
        <circle cx={px(lastIdx)} cy={py(values[lastIdx]!)} r={3} fill={ACCENT} />
      )}
    </svg>
  );
}

/** Line chart with gridlines, axis labels and hover tooltips (native title).
 *  Pass formatValue to show formatted values (e.g. durations) on hover. */
export function LineChart({
  points,
  suffix = '',
  height = 220,
  formatValue,
}: {
  points: ChartPoint[];
  suffix?: string;
  height?: number;
  formatValue?: (value: number) => string;
}) {
  const W = 640;
  const H = height;
  const PAD = { l: 46, r: 14, t: 16, b: 32 };
  const yMax = niceMax(points.map((p) => p.value));
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const px = (i: number) => PAD.l + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const py = (v: number) => PAD.t + innerH - (v / yMax) * innerH;
  const step = Math.max(1, Math.ceil(points.length / 8));

  const segments: string[] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length === 0) return;
    segments.push(run.map((i, j) => `${j === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(points[i]!.value!).toFixed(1)}`).join(' '));
    run = [];
  };
  points.forEach((p, i) => {
    if (p.value === null) flush();
    else run.push(i);
  });
  flush();
  const firstIdx = points.findIndex((p) => p.value !== null);
  const lastIdx = points.map((p, i) => (p.value === null ? -1 : i)).reduce((a, b) => Math.max(a, b), -1);
  const area =
    segments.length > 0 && firstIdx >= 0
      ? `${segments[0]} L${px(lastIdx).toFixed(1)},${PAD.t + innerH} L${px(firstIdx).toFixed(1)},${PAD.t + innerH} Z`
      : '';

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Line chart">
      <defs>
        <linearGradient id="dashArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={ACCENT} stopOpacity={0.18} />
          <stop offset="100%" stopColor={ACCENT} stopOpacity={0} />
        </linearGradient>
      </defs>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + innerH * (1 - f)} y2={PAD.t + innerH * (1 - f)} stroke={GRID} strokeWidth={1} />
          <text x={PAD.l - 8} y={PAD.t + innerH * (1 - f) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
            {(yMax * f).toLocaleString('en-GB')}
            {suffix}
          </text>
        </g>
      ))}
      {area && <path d={area} fill="url(#dashArea)" />}
      {segments.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={ACCENT} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {points.map((p, i) =>
        p.value === null ? null : (
          <circle key={i} cx={px(i)} cy={py(p.value)} r={3.5} fill="#ffffff" stroke={ACCENT} strokeWidth={2}>
            <title>
              {p.label}: {formatValue ? formatValue(p.value) : `${p.value.toLocaleString('en-GB')}${suffix}`}
            </title>
          </circle>
        ),
      )}
      {points.map((p, i) =>
        i % step === 0 || i === points.length - 1 ? (
          <text key={i} x={px(i)} y={H - 10} textAnchor="middle" fontSize={11} fill={MUTED}>
            {p.label}
          </text>
        ) : null,
      )}
    </svg>
  );
}

export interface MultiLineSeries {
  label: string;
  color: string;
  points: ChartPoint[];
}

/** Two-or-more-series line chart (same grid/axis style as LineChart).
 *  All series share the x labels of the first series (same days). Null
 *  values break a series' line. Pass formatAxis to render axis ticks
 *  (e.g. clock times) instead of plain numbers. */
export function MultiLineChart({
  series,
  height = 220,
  suffix = '',
  formatValue,
  formatAxis,
}: {
  series: MultiLineSeries[];
  height?: number;
  suffix?: string;
  formatValue?: (value: number) => string;
  formatAxis?: (value: number) => string;
}) {
  const W = 640;
  const H = height;
  const PAD = { l: 46, r: 14, t: 16, b: 32 };
  const allValues = series.flatMap((s) => s.points.map((p) => p.value));
  const yMax = niceMax(allValues);
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const n = Math.max(0, ...series.map((s) => s.points.length));
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  const px = (i: number) => PAD.l + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const py = (v: number) => PAD.t + innerH - (v / yMax) * innerH;
  const step = Math.max(1, Math.ceil(n / 8));
  const axisLabel = (f: number) =>
    formatAxis ? formatAxis(yMax * f) : `${(yMax * f).toLocaleString('en-GB')}${suffix}`;

  const segmentsFor = (points: ChartPoint[]): string[] => {
    const segments: string[] = [];
    let run: number[] = [];
    const flush = () => {
      if (run.length === 0) return;
      segments.push(run.map((i, j) => `${j === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(points[i]!.value!).toFixed(1)}`).join(' '));
      run = [];
    };
    points.forEach((p, i) => {
      if (p.value === null) flush();
      else run.push(i);
    });
    flush();
    return segments;
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-4 px-1 text-xs text-slate-500">
        {series.map((s) => (
          <span key={s.label} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Multi-series line chart">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + innerH * (1 - f)} y2={PAD.t + innerH * (1 - f)} stroke={GRID} strokeWidth={1} />
            <text x={PAD.l - 8} y={PAD.t + innerH * (1 - f) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
              {axisLabel(f)}
            </text>
          </g>
        ))}
        {series.map((s) =>
          segmentsFor(s.points).map((d, i) => (
            <path key={`${s.label}-${i}`} d={d} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          )),
        )}
        {series.map((s) =>
          s.points.map((p, i) =>
            p.value === null ? null : (
              <circle key={`${s.label}-${i}`} cx={px(i)} cy={py(p.value)} r={3.5} fill="#ffffff" stroke={s.color} strokeWidth={2}>
                <title>
                  {p.label} · {s.label}: {formatValue ? formatValue(p.value) : `${p.value.toLocaleString('en-GB')}${suffix}`}
                  {p.note ? ` — ${p.note}` : ''}
                </title>
              </circle>
            ),
          ),
        )}
        {labels.map((label, i) =>
          i % step === 0 || i === labels.length - 1 ? (
            <text key={i} x={px(i)} y={H - 10} textAnchor="middle" fontSize={11} fill={MUTED}>
              {label}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

/** Bar chart with hover tooltips (native title) and value labels.
 *  Pass formatValue to show formatted values (e.g. durations) on hover. */
export function BarChart({
  points,
  suffix = '',
  formatValue,
}: {
  points: ChartPoint[];
  suffix?: string;
  formatValue?: (value: number) => string;
}) {
  const W = 640;
  const H = 220;
  const PAD = { l: 46, r: 14, t: 22, b: 32 };
  const yMax = niceMax(points.map((p) => p.value));
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const slot = innerW / Math.max(points.length, 1);
  const barW = Math.min(slot * 0.55, 34);
  const step = Math.max(1, Math.ceil(points.length / 8));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Bar chart">
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + innerH * (1 - f)} y2={PAD.t + innerH * (1 - f)} stroke={GRID} strokeWidth={1} />
          <text x={PAD.l - 8} y={PAD.t + innerH * (1 - f) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
            {(yMax * f).toLocaleString('en-GB')}
            {suffix}
          </text>
        </g>
      ))}
      {points.map((p, i) => {
        const v = p.value ?? 0;
        const h = (v / yMax) * innerH;
        const x = PAD.l + i * slot + (slot - barW) / 2;
        const y = PAD.t + innerH - h;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={Math.max(h, 0)} rx={4} fill={p.color ?? ACCENT} opacity={v === 0 ? 0.25 : 0.9}>
              <title>
                {p.label}: {formatValue ? formatValue(v) : `${v.toLocaleString('en-GB')}${suffix}`}{p.note ? ` · ${p.note}` : ''}
              </title>
            </rect>
            {v > 0 && points.length <= 14 && (
              <text x={x + barW / 2} y={y - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill={MUTED}>
                {v.toLocaleString('en-GB')}
              </text>
            )}
          </g>
        );
      })}
      {points.map((p, i) =>
        i % step === 0 || i === points.length - 1 ? (
          <text key={i} x={PAD.l + i * slot + slot / 2} y={H - 10} textAnchor="middle" fontSize={11} fill={MUTED}>
            {p.label}
          </text>
        ) : null,
      )}
    </svg>
  );
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

/** Donut chart with a legend. Centre shows the total. Pass centerLabel
 *  (e.g. 'minutes') and formatValue (e.g. durations) to reuse it outside
 *  the lead dashboard — both default to the lead behaviour. */
export function DonutChart({
  segments,
  centerLabel = 'leads',
  formatValue,
}: {
  segments: DonutSegment[];
  centerLabel?: string;
  formatValue?: (value: number) => string;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const R = 80;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
      <svg viewBox="0 0 200 200" className="h-44 w-44 shrink-0" role="img" aria-label="Distribution chart">
        <g transform="rotate(-90 100 100)">
          <circle cx={100} cy={100} r={R} fill="none" stroke={GRID} strokeWidth={26} />
          {segments
            .filter((s) => s.value > 0)
            .map((s) => {
              const len = (s.value / Math.max(total, 1)) * C;
              const el = (
                <circle
                  key={s.label}
                  cx={100}
                  cy={100}
                  r={R}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={26}
                  strokeDasharray={`${len} ${C - len}`}
                  strokeDashoffset={-offset}
                >
                  <title>
                    {s.label}: {formatValue ? formatValue(s.value) : s.value.toLocaleString('en-GB')} (
                    {total > 0 ? Math.round((s.value / total) * 1000) / 10 : 0}%)
                  </title>
                </circle>
              );
              offset += len;
              return el;
            })}
        </g>
        <text x={100} y={96} textAnchor="middle" fontSize={26} fontWeight={700} fill="var(--text)">
          {total.toLocaleString('en-GB')}
        </text>
        <text x={100} y={118} textAnchor="middle" fontSize={12} fill={MUTED}>
          {centerLabel}
        </text>
      </svg>
      <ul className="w-full space-y-2">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2 text-sm">
            <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
            <span className="flex-1 text-slate-700">{s.label}</span>
            <span className="font-semibold text-slate-900">
              {formatValue ? formatValue(s.value) : s.value.toLocaleString('en-GB')}
            </span>
            <span className="w-12 text-right text-xs text-slate-500">
              {total > 0 ? `${Math.round((s.value / total) * 1000) / 10}%` : '—'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface HorizontalBarPoint {
  label: string;
  value: number;
  color?: string;
}

/** Horizontal bar chart: one row per item, label on the left, value on
 *  the right. Pass formatValue to show formatted values (e.g. durations)
 *  on hover and in the value column. */
export function HorizontalBarChart({
  points,
  formatValue,
  compact = false,
}: {
  points: HorizontalBarPoint[];
  formatValue?: (value: number) => string;
  compact?: boolean;
}) {
  const W = 640;
  const ROW_H = compact ? 20 : 34;
  const LABEL_W = compact ? 175 : 190;
  const FONT = compact ? 10 : 12;
  const BAR_H = compact ? 11 : 18;
  const H = Math.max(points.length * ROW_H + 12, 60);
  const max = Math.max(0, ...points.map((p) => p.value));
  const barAreaW = W - LABEL_W - 100;
  const shown = (label: string) => (label.length > 26 ? `${label.slice(0, 25)}…` : label);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Horizontal bar chart">
      {points.map((p, i) => {
        const y = 6 + i * ROW_H;
        const w = max > 0 ? (p.value / max) * barAreaW : 0;
        return (
          <g key={p.label}>
            <text x={0} y={y + (compact ? 10 : 15)} fontSize={FONT} fill="var(--text)">
              <title>{p.label}</title>
              {shown(p.label)}
            </text>
            <rect
              x={LABEL_W}
              y={y}
              width={Math.max(w, 0)}
              height={BAR_H}
              rx={compact ? 3 : 4}
              fill={p.color ?? ACCENT}
              opacity={p.value === 0 ? 0.25 : 0.9}
            >
              <title>
                {p.label}: {formatValue ? formatValue(p.value) : p.value.toLocaleString('en-GB')}
              </title>
            </rect>
            <text x={LABEL_W + w + 8} y={y + (compact ? 10 : 15)} fontSize={FONT} fontWeight={600} fill={MUTED}>
              {formatValue ? formatValue(p.value) : p.value.toLocaleString('en-GB')}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
