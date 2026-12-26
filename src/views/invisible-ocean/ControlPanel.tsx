import { memo, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, LocateFixed } from 'lucide-react';
import type { ControlPanelProps } from '../../lib/view-types';
import { dateLabel, dayOf, frame, lastDay, loadTracks, type Fix, type Track } from './tracks';
import './ocean.css';

// UNESCO 1983, Saunders & Fofonoff standard-ocean approximation.
// https://data.ngdc.noaa.gov/platforms/ocean/nos/DAPRs/OPR-O167-FA-04.pdf (Sea-Bird AN 69)
function depth(p: number, latitude: number) {
  const x = Math.sin(latitude * Math.PI / 180) ** 2;
  const g = 9.780318 * (1 + (5.2788e-3 + 2.36e-5 * x) * x) + 1.092e-6 * p;
  return (((-1.82e-15 * p + 2.279e-10) * p - 2.2512e-5) * p + 9.72659) * p / g;
}

const Profile = memo(function Profile({ fix }: { fix: Fix }) {
  const [pressure, setPressure] = useState(0);
  const samples = fix.samples;
  if (!samples.length) return <p>No paired readings passed QC at this fix. Try another cycle.</p>;
  const [p, t, s] = samples.reduce((a, b) =>
    Math.abs(b[0] - pressure) < Math.abs(a[0] - pressure) ? b : a);
  const y = (v: number) => 30 + v * 0.08;
  return (
    <div className="io-chart">
      <svg viewBox="0 0 300 206" role="img" aria-label="Temperature and practical salinity by pressure, increasing downward"
        onPointerMove={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          setPressure(((e.clientY - rect.top) * 206 / rect.height - 30) / 0.08);
        }}>
        <text x="2" y="24">dbar</text>
        {[0, 500, 1000, 1500, 2000].map(mark => (
          <g key={mark}>
            <text x="30" textAnchor="end" y={y(mark) + 4}>{mark}</text>
            <path d={`M36 ${y(mark)}H296`} stroke="currentColor" opacity=".18" />
          </g>
        ))}
        {([1, 2] as const).map(col => {
          const left = col === 1 ? 43 : 183;
          const min = col === 1 ? 0 : 33;
          const max = col === 1 ? 32 : 37;
          const x = (v: number) => left + 108 * (v - min) / (max - min);
          return (
            <g key={col} color={col === 1 ? '#ffbf63' : '#58dce3'}>
              <text x={left + 54} y="10" textAnchor="middle">{col === 1 ? 'Temperature °C' : 'Salinity PSS-78'}</text>
              <text x={left} y="24">{min}</text>
              <text x={left + 108} y="24" textAnchor="end">{max}</text>
              {samples.map((sample, i) => {
                const before = samples[i - 1];
                const px = x(sample[col]), py = y(sample[0]);
                return (
                  <g key={i}>
                    {before && sample[0] - before[0] <= (sample[0] < 200 ? 20 : 85) &&
                      <line x1={x(before[col])} y1={y(before[0])} x2={px} y2={py} stroke="currentColor" strokeWidth="1.5" />}
                    <circle cx={px} cy={py} r={sample[0] === p ? 4 : 1.4} fill="currentColor" />
                  </g>
                );
              })}
            </g>
          );
        })}
        <path d={`M36 ${y(p)}H296`} stroke="white" strokeDasharray="3 3" opacity=".65" />
      </svg>
      <div className="io-reading">
        <span>{p} dbar · ≈{Math.round(depth(p, fix.xy[1]))} m</span>
        <strong>{t.toFixed(3)} °C</strong><b>{s.toFixed(3)}</b>
      </div>
      <input type="range" aria-label="Inspect sampled level" min={0} max={samples.length - 1}
        value={samples.findIndex(row => row[0] === p)}
        aria-valuetext={`${p} dbar, ${t} degrees Celsius, practical salinity ${s}`}
        onChange={e => setPressure(samples[+e.target.value][0])} />
    </div>
  );
});

export function ControlPanel({ values, setControls, flyTo }: ControlPanelProps) {
  const [tracks, setTracks] = useState<Track[]>([]);
  useEffect(() => {
    // The map mount reports load errors through the stage status.
    loadTracks().then(setTracks, () => {});
  }, []);
  const day = Number(values.day);
  const track = tracks.find(f => f.wmo === values.wmo);
  if (!track) return null;
  const { xy, prev, next, state } = frame(track, day);
  const previous = prev && dayOf(prev) === day ? track.fixes[track.fixes.indexOf(prev) - 1] : prev;
  const seek = (day: number) => setControls({ day, playing: false });
  const focus = (target: Track) => {
    const f = frame(target, day);
    flyTo({ center: f.xy ?? f.prev?.xy ?? target.fixes[0].xy, zoom: 4.5 });
  };
  return (
    <div className="io-panel">
      <div className="io-row">
        <button className="io-play" onClick={() => setControls({
          playing: !values.playing, day: day === lastDay ? 0 : day,
        })}>{values.playing ? <Pause size={14} /> : <Play size={14} />}{values.playing ? 'Pause' : 'Play'}</button>
        <strong>{dateLabel(day)} UTC</strong>
      </div>
      <input type="range" aria-label="Replay date" min={0} max={lastDay} value={day}
        aria-valuetext={dateLabel(day)} onChange={e => seek(+e.target.value)} />
      <div className="io-row io-years"><span>Jan 2021</span><span>Dec 2022</span></div>
      <div className="io-row">
        <select aria-label="Argo float" value={track.wmo} onChange={e => {
          setControls({ wmo: e.target.value, playing: false });
          focus(tracks[e.target.selectedIndex]);
        }}>
          {tracks.map(f => <option key={f.wmo} value={f.wmo}>Argo {f.wmo}</option>)}
        </select>
        <button aria-label="Locate float" title="Center on float or available fix" onClick={() => focus(track)}><LocateFixed size={16} /></button>
        <button aria-label="Previous fix" disabled={!previous} onClick={() => previous && seek(dayOf(previous))}><ChevronLeft size={17} /></button>
        <button aria-label="Next fix" disabled={!next} onClick={() => next && seek(dayOf(next))}><ChevronRight size={17} /></button>
      </div>
      <div className="io-caption">{state} · {prev ? `Profile ${dateLabel(dayOf(prev))}` : 'No profile yet'}</div>
      {prev && <Profile fix={prev} />}
      {!xy && <p>No position on this day. Use the arrows to visit a fix.</p>}
      <p>Slide to inspect measured pairs · adjusted QC 1. Depth in metres is approximate. Salinity is unitless.</p>
    </div>
  );
}
