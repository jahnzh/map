import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { dataUrl, fetchCachedJson } from '../../lib/view-types';
import { film } from './film';
import { archiveBins, chapterDates, tick, yearAt, yearText, type Source } from './timeline';

interface Archive {
  years: number[];
  sedimentary: { estimate: number; uncertainty: number; unit: string }[];
  note: string;
  sources: Source[];
}

export function Sources({ items }: { items: readonly Source[] }) {
  return (
    <ul>
      {items.map(({ title, url, credit }, i) => (
        <li key={i}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            {title} ↗
          </a>
          <small>{credit}</small>
        </li>
      ))}
    </ul>
  );
}

const anchors = chapterDates(film.shots);

function Samples({ rows }: { rows: Archive['sedimentary'] }) {
  const [n, set] = useState(1);
  const { estimate, uncertainty, unit } = rows[n - 1];
  const id = 'Lab-' + String(n).padStart(3, '0');
  const method = unit.startsWith('OSL') ? 'Optically stimulated luminescence' : 'Radiocarbon';
  return (
    <details>
      <summary>{rows.length} laboratory ages</summary>
      <p>
        Flood deposits and nearby material can help date a flood. Each sample has its own uncertainty. These
        ages are separate from the documentary years.
      </p>
      <div className="samples">
        <div className="readout">
          <button disabled={n === 1} aria-label="Previous sample" onClick={() => set(n - 1)}>
            <ChevronLeft />
          </button>
          <div>{id}</div>
          <button disabled={n === rows.length} aria-label="Next sample" onClick={() => set(n + 1)}>
            <ChevronRight />
          </button>
        </div>
        <input
          type="range"
          min={1}
          max={rows.length}
          aria-label="Laboratory sample"
          value={n}
          aria-valuetext={id}
          onChange={(e) => set(e.target.valueAsNumber)}
        />
        <div aria-live="polite" aria-atomic="true">
          <small>{method}</small>
          <strong>
            {estimate} ± {uncertainty}
          </strong>
          <div>{unit}</div>
        </div>
      </div>
      <p>
        ± gives the reported error. OSL measures a mineral signal that builds after burial, when sunlight no
        longer resets it. Ages count back from the year of measurement. The radiocarbon ages count back from
        1950 and require calibration before comparison with calendar dates. Preservation and sampling affect
        which deposits enter this record.
      </p>
    </details>
  );
}

export function RecordPanel({
  index,
  elapsed,
  jump,
}: {
  index: number;
  elapsed: number;
  jump: (index: number, offset?: number) => void;
}) {
  const slider = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<Archive | null>();
  useEffect(() => {
    fetchCachedJson<Archive>(dataUrl('beneath-kaifeng/floods.json')).then(setData, () => setData(null));
  }, []);
  const [chosen, select] = useState(
    () => anchors.filter((a) => a.i === index && a.offset <= elapsed).pop()?.year,
  );
  if (!data)
    return <p>{data === null ? 'The record could not load. Reopen to retry.' : 'Reading the record…'}</p>;
  const years = data.years;
  const year = chosen ?? years[0];
  const lo = tick(years[0]);
  const last = years[years.length - 1];
  const hi = tick(Math.max(last, ...anchors.map((a) => a.year)));
  const x = (y: number) => (100 * (tick(y) - lo)) / (hi - lo);
  const prior = years.filter((y) => y < year).pop();
  const next = years.find((y) => y > year);
  const bins = archiveBins(years);
  const selected = bins.find((b) => year >= b.start && year <= b.end);
  const max = Math.max(...bins.map((b) => b.count));
  const status = years.includes(year)
    ? 'Listed in the archive'
    : year > last
      ? 'Beyond the archive'
      : 'No entry in the archive';
  return (
    <>
      <p>
        <strong>{years.length} documentary years</strong> · {yearText(years[0])} to {yearText(last)}
        <small>
          Yellow River only. Bars count years in the data file in 25-year groups, ending with 1974–82. A year
          gives no location or event count. Gaps can reflect selection or missing records.
        </small>
        <small>
          The study selected natural June–August breaches and overtops. Its tables include years missing from
          the file and omit some years the file lists.
        </small>
      </p>
      <div className="readout">
        <button aria-label="Previous recorded year" disabled={!prior} onClick={() => select(prior!)}>
          <ChevronLeft />
        </button>
        <div aria-live="polite" aria-atomic="true">
          {yearText(year)}
          <small>{status}</small>
        </div>
        <button aria-label="Next recorded year" disabled={!next} onClick={() => select(next!)}>
          <ChevronRight />
        </button>
      </div>
      <div className="histogram">
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${hi - lo} ${max}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {bins.map((b) => (
            <rect
              key={b.start}
              x={tick(b.start) - lo}
              width={(tick(b.end) - tick(b.start) + 1) * 0.92}
              y={max - b.count}
              height={b.count}
              fill={selected === b ? '#fff7e6' : undefined}
            />
          ))}
        </svg>
        {anchors.map((a) => (
          <i key={a.year + '-' + a.i} style={{ left: x(a.year) + '%' }} />
        ))}
        <b style={{ left: x(year) + '%' }} />
        <input
          type="range"
          ref={slider}
          aria-label="Explore year"
          min={lo}
          max={hi}
          value={tick(year)}
          aria-valuetext={yearText(year) + ', ' + status}
          onChange={(e) => select(yearAt(e.target.valueAsNumber))}
        />
      </div>
      <div className="axis">
        <span>{yearText(yearAt(lo))}</span>
        <span>Peak {max} years</span>
        <span>{yearText(yearAt(hi))}</span>
      </div>
      <div className="year-step">
        <button
          aria-label="One year earlier"
          disabled={tick(year) === lo}
          onClick={() => select(yearAt(tick(year) - 1))}
        >
          −1
        </button>
        <small>
          {selected ? (
            <>
              {yearText(selected.start)} – {yearText(selected.end)}
              <br />
              {selected.count} listed {selected.count === 1 ? 'year' : 'years'}
            </>
          ) : (
            'File ends in ' + yearText(last)
          )}
        </small>
        <button
          aria-label="One year later"
          disabled={tick(year) === hi}
          onClick={() => select(yearAt(tick(year) + 1))}
        >
          +1
        </button>
      </div>
      {[1642, 1931, 1951].includes(year) && (
        <p>
          For example, the file lists {year} and the paper’s summer tables omit it.
          {year === 1931
            ? ' The Yellow River file cannot identify the Yangtze flood in Wuhan.'
            : ' A year alone cannot identify a particular flood.'}
        </p>
      )}
      {year === 1938 && (
        <p>
          The file omits 1938. The study excludes military cuts such as the deliberate breach at Huayuankou.
        </p>
      )}
      {year === 1947 && <p>The file omits 1947. This chapter date marks restoration of the channel.</p>}
      <h3>Chapter dates</h3>
      <p>
        Diamonds mark dates from both rivers. Select a date to compare it with the file, or a title to visit
        the film.
      </p>
      {anchors.map(({ year: y, i, offset, title }) => (
        <div key={i + '-' + y} className="anchor">
          <button
            aria-pressed={year === y}
            onClick={(e) => {
              select(y);
              slider.current?.focus({ preventScroll: true });
              e.currentTarget.closest('dialog')?.scrollTo(0, 0);
            }}
          >
            ◇ {yearText(y)}
          </button>
          <button onClick={() => jump(i, offset)}>{title} ↗</button>
        </div>
      ))}
      <Samples rows={data.sedimentary} />
      <h3>Reading the archive</h3>
      <p>{data.note}</p>
      <p>
        The downloadable file lists one row per year. The paper’s tables can list multiple records for a year,
        including two for 1982. The bars count years in the file, regardless of the number of breaches.
      </p>
      <Sources items={data.sources} />
    </>
  );
}
