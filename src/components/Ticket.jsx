import { useState } from 'react';
import { formatRuntime } from '../lib.js';

const frNumber = (v) => String(v).replace('.', ',');

function ratingFields(r) {
  const fields = [];
  if (r.tmdb) fields.push(['TMDB', frNumber(r.tmdb.value.toFixed(1)), '/10']);
  if (r.imdb) fields.push(['IMDb', frNumber(r.imdb), '/10']);
  if (r.rottenTomatoes) fields.push(['Rotten Tomatoes', r.rottenTomatoes.replace('%', ''), '%']);
  if (r.metacritic) fields.push(['Metacritic', r.metacritic, '/100']);
  return fields;
}

/** Le ticket tiré. `leaving` : il est arraché ; `stamped` : texte du tampon (« Vu », « Aimé »…) ou false. */
export default function Ticket({ item: d, myProviders, why = [], leaving, stamped }) {
  const [expanded, setExpanded] = useState(false);

  const meta = [d.year];
  if (d.type === 'movie') meta.push(formatRuntime(d.runtime));
  else if (d.seasons) meta.push(`${d.seasons} saison${d.seasons > 1 ? 's' : ''}`);
  meta.push(...d.genres.slice(0, 2));

  const mine = d.providers.filter((p) => myProviders.includes(p.id));
  const providers = mine.length ? mine : d.providers;
  const fields = ratingFields(d.ratings);
  const longOverview = (d.overview?.length ?? 0) > 240;
  const wide = d.backdrop ?? d.poster;

  return (
    <article className={`ticket${leaving ? ' is-leaving' : ''}`} aria-live="polite">
      {d.poster && <img className="ticket-poster" src={d.poster} alt={`Affiche de ${d.title}`} />}

      <div className="ticket-content">
        <div className="ticket-head">
          <span>{d.type === 'movie' ? 'Film' : 'Série'}</span>
          <span>N° {String(d.id).padStart(6, '0')}</span>
        </div>

        {wide && <img className="ticket-wide" src={wide} alt="" />}

        <h2 className="ticket-title">{d.title}</h2>
        <p className="ticket-meta">{meta.filter(Boolean).join(', ')}</p>
        {why.length > 0 && (
          <p className="ticket-why">
            <span>Pour toi</span> {why.join(' · ')}
          </p>
        )}
        {d.originalTitle && d.originalTitle !== d.title && (
          <p className="ticket-original">Titre original : {d.originalTitle}</p>
        )}
        {d.tagline && <p className="ticket-tagline">{d.tagline}</p>}

        {fields.length > 0 && (
          <dl className="ticket-fields">
            {fields.map(([label, value, unit]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {value}
                  <small>{unit}</small>
                </dd>
              </div>
            ))}
          </dl>
        )}

        {d.overview ? (
          <p className={`ticket-overview${longOverview && !expanded ? ' is-clamped' : ''}`}>{d.overview}</p>
        ) : (
          <p className="ticket-overview">Pas de synopsis en français pour ce titre.</p>
        )}
        {longOverview && (
          <button className="ticket-more" onClick={() => setExpanded((e) => !e)}>
            {expanded ? 'Réduire le synopsis' : 'Lire tout le synopsis'}
          </button>
        )}

        <div className="ticket-stub">
          <span className="ticket-stub-label">À voir sur</span>
          <div className="ticket-logos">
            {providers.map((p) =>
              p.logo ? <img key={p.id} src={p.logo} alt={p.name} title={p.name} /> : <span key={p.id}>{p.name}</span>,
            )}
          </div>
          <a href={d.watchLink ?? `https://www.themoviedb.org/${d.type}/${d.id}`} target="_blank" rel="noreferrer">
            Voir où regarder
          </a>
        </div>
      </div>

      {stamped && (
        <div className="stamp" aria-label={`Tamponné ${stamped}`}>
          {stamped}
        </div>
      )}
    </article>
  );
}
