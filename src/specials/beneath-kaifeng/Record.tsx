import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { dataUrl, fetchCachedJson } from '../../lib/view-types';
import { film } from './film';
import { tick, yearAt, yearText, type Source } from './timeline';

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

export function RecordPanel({ index, jump }: { index: number; jump: (index: number) => void }) {
  const [data, setData] = useState<Archive | null>();
  useEffect(() => {
    fetchCachedJson<Archive>(dataUrl('beneath-kaifeng/floods.json')).then(setData, () => setData(null));
  }, []);
  const [chosen, select] = useState(film.shots[index].year);
  if (!data)
    return <p>{data === null ? 'The record could not load. Reopen to retry.' : 'Reading the record…'}</p>;
  const anchors = film.shots.flatMap((c, i) => (c.year ? [{ year: c.year, i }] : []));
  const years = data.years;
  const year = chosen ?? years[0];
  const lo = tick(Math.min(...years, ...anchors.map((a) => a.year)));
  const hi = tick(Math.max(...years, ...anchors.map((a) => a.year)));
  const x = (y: number) => (100 * (tick(y) - lo)) / (hi - lo);
  const prior = years.filter((y) => y < year).pop();
  const next = years.find((y) => y > year);
  const counts = Array<number>(Math.ceil((hi - lo + 1) / 25)).fill(0);
  for (const y of years) counts[Math.floor((tick(y) - lo) / 25)]++;
  const max = Math.max(...counts);
  return (
    <>
      <p>
        Yellow River · documentary entries per 25 years, starting in {yearText(yearAt(lo))}. The last interval
        may be partial. Gaps can reflect missing records.
      </p>
      <div className="readout">
        <button aria-label="Previous recorded year" disabled={!prior} onClick={() => select(prior!)}>
          <ChevronLeft />
        </button>
        <div>
          {yearText(year)}
          <small>
            {years.includes(year)
              ? 'Recorded'
              : year < years[0] || year > years[years.length - 1]
                ? 'Outside record'
                : 'No entry'}
          </small>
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
          {counts.map((count, i) => (
            <rect key={i} x={i * 25} width={23} y={max - count} height={count} />
          ))}
        </svg>
        {anchors.map((a) => (
          <i key={a.i} style={{ left: x(a.year) + '%' }} />
        ))}
        <b style={{ left: x(year) + '%' }} />
        <input
          aria-label="Explore year"
          type="range"
          min={lo}
          max={hi}
          value={tick(year)}
          aria-valuetext={yearText(year)}
          onChange={(e) => select(yearAt(e.target.valueAsNumber))}
        />
      </div>
      <div className="axis">
        <span>{yearText(yearAt(lo))}</span>
        <span>Peak {max}</span>
        <span>{yearText(yearAt(hi))}</span>
      </div>
      <h3>Chapter anchors</h3>
      <p>Diamonds mark story dates across both river systems. They needn’t coincide with an entry.</p>
      {anchors.map(({ year: y, i }) => (
        <div key={i} className="anchor">
          <button aria-pressed={year === y} onClick={() => select(y)}>
            ◇ {yearText(y)}
          </button>
          <button onClick={() => jump(i)}>{film.shots[i].title} ↗</button>
        </div>
      ))}
      <details>
        <summary>Sedimentary evidence · {data.sedimentary.length} dates</summary>
        <p>Laboratory estimates and reported uncertainties, kept off the calendar axis.</p>
        <ol>
          {data.sedimentary.map(({ estimate, uncertainty, unit }, i) => (
            <li key={i}>
              {estimate} ± {uncertainty} {unit}
            </li>
          ))}
        </ol>
      </details>
      <h3>How to read this record</h3>
      <p>{data.note}</p>
      <Sources items={data.sources} />
    </>
  );
}
