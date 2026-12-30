import { type RefObject, useEffect, useRef, useState } from 'react';
import { catalog, key, type Subject, type Photo } from './catalog';
import './photos.css';

const asset = (photo: Photo, size: string) =>
  import.meta.env.BASE_URL + 'food-photos/' + photo.id + '-' + size + '.webp';

function Byline({ photo }: { photo: Photo }) {
  return <span className="photo-byline">
    {photo.authorUrl
      ? <a href={photo.authorUrl} target="_blank" rel="noreferrer">
          {photo.author}{photo.adjacentCredit && ' · ' + new URL(photo.authorUrl).hostname}
        </a>
      : photo.author}
    {' ('}<a href={photo.licenseUrl} target="_blank" rel="noreferrer">{photo.license}</a>{')'}
  </span>;
}

function Credit({ photo }: { photo: Photo }) {
  return <div className="photo-credit">
    <a href={photo.source} target="_blank" rel="noreferrer">{photo.title} ↗</a>
    {' · '}<Byline photo={photo} />
    {' · '}{photo.changes}
  </div>;
}

function Portrait({ photo, name, detailRef }: {
  photo: Photo; name: string; detailRef: RefObject<HTMLElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState(false);
  const [largeFailed, setLargeFailed] = useState(false);
  if (failed) return null;
  const label = photo.example ?? 'Food example · location may differ';
  return <figure className="photo-portrait">
    <button className="photo-expand" aria-label={'Enlarge photo of ' + name} aria-haspopup="dialog" aria-description={photo.alt}
      onClick={() => { setOpen(true); dialog.current?.showModal(); }}>
      <img loading="lazy" decoding="async" alt={photo.alt}
        onError={event => {
          if (event.currentTarget.closest('figure')?.contains(document.activeElement)) detailRef.current?.focus();
          setFailed(true);
        }}
        style={photo.contain ? { objectFit: 'contain' } : undefined}
        src={asset(photo, 'panel')} />
      <span aria-hidden="true">⤢ Enlarge</span>
    </button>
    <figcaption>{photo.adjacentCredit && <Byline photo={photo} />}{name} · {label}</figcaption>
    <details><summary>Photo credit</summary><Credit photo={photo} /></details>
    <dialog ref={dialog} aria-label={name + ' photo'} onClose={() => { setOpen(false); setZoom(false); }}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div>
        <header>
          <strong>{name}</strong>
          <button onClick={() => setZoom(!zoom)} aria-pressed={zoom}>{zoom ? 'Fit' : 'Zoom +'}</button>
          <button onClick={() => dialog.current?.close()}>Close ×</button>
        </header>
        {open && <div className="photo-viewport" role="region" aria-label="Photo" tabIndex={zoom ? 0 : undefined}>
          <img alt={photo.alt} src={asset(photo, largeFailed ? 'panel' : 'large')}
            className={zoom ? 'zoomed' : undefined} onError={() => setLargeFailed(true)} />
        </div>}
        <p>{label}</p>
        <Credit photo={photo} />
      </div>
    </dialog>
  </figure>;
}

function Thumbnail({ photo }: { photo: Photo }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <img loading="lazy" decoding="async" alt="" width="132" height="74"
    style={photo.contain ? { objectFit: 'contain' } : undefined}
    src={asset(photo, 'thumb')} onError={() => setFailed(true)} />;
}

function Browse<T extends Subject>({ rows, lookup, visit, mapped }: {
  mapped: (row: T) => boolean;
  rows: T[]; lookup: ReturnType<typeof catalog>; visit: (row: T) => void;
}) {
  const [start, setStart] = useState(0);
  const pageSize = 2;
  const page = rows.slice(start, start + pageSize);
  const credits = [...new Set(page.map(lookup).filter((p): p is Photo => !!p))];
  return <div className="photo-browse" role="group" aria-label="Browse results">
    <div className="photo-cards">
      {page.map(row => {
        const photo = lookup(row);
        return <div className="photo-card" key={key(row)}>
          <button onClick={() => visit(row)}>
            {photo && <Thumbnail photo={photo} />}
            <b dir="auto">{row.foodName}</b>
            <span dir="auto">{row.city ?? row.place}{!mapped(row) && ' · No pin'}</span>
            {photo?.example && <span>{photo.example}</span>}
          </button>
          {photo?.adjacentCredit && <Byline photo={photo} />}
        </div>;
      })}
    </div>
    <div className="photo-pages">
      {rows.length > pageSize && <button aria-label="Previous results" disabled={!start} onClick={() => setStart(start - pageSize)}>‹</button>}
      <span aria-live="polite">{start + 1}–{start + page.length} / {rows.length}</span>
      {rows.length > pageSize && <button aria-label="Next results" disabled={start + pageSize >= rows.length} onClick={() => setStart(start + pageSize)}>›</button>}
    </div>
    {!!credits.length && <details><summary>Example photos · credits</summary>
      {credits.map(photo => <Credit key={photo.id} photo={photo} />)}
    </details>}
  </div>;
}

export function Photos<T extends Subject>({ rows, selected, visit, mapped, detailRef }: {
  detailRef: RefObject<HTMLElement | null>;
  mapped: (row: T) => boolean;
  rows: T[]; selected?: T; visit: (row: T) => void;
}) {
  const [lookup, setLookup] = useState<ReturnType<typeof catalog>>();
  const top = useRef<HTMLDivElement>(null);
  const fromCard = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    import('../../../pipelines/food-photos/ledger.json').then(({ default: data }) => {
      if (active) setLookup(() => catalog(data));
    }).catch(() => {}); // The existing picker works offline without the photo chunk.
    return () => { active = false; };
  }, []);
  useEffect(() => {
    // Wait for the sibling article ref to attach before moving focus.
    const requested = fromCard.current;
    fromCard.current = null;
    if (!selected) return;
    // Only move focus when replacing the activated card. Pickers and map
    // controls keep their own focus even if the ledger finishes loading later.
    const fromBrowse = requested === key(selected);
    if (fromBrowse) {
      const target = top.current?.querySelector('button') ?? detailRef.current;
      target?.focus({ preventScroll: true });
      if (!top.current) target?.scrollIntoView({ block: 'start' });
    }
    top.current?.scrollIntoView({ block: 'start' });
  }, [selected, lookup, detailRef]);
  if (!lookup || !rows.length) return null;
  if (!selected) return <Browse key={rows.map(key).join('|')} rows={rows} lookup={lookup} mapped={mapped}
    visit={row => { fromCard.current = key(row); visit(row); }} />;
  const photo = lookup(selected);
  return photo ? <div ref={top}><Portrait detailRef={detailRef} key={photo.id} photo={photo} name={selected.foodName} /></div> : null;
}
