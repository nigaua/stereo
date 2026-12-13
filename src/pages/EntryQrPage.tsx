import { lazy, Suspense, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowUpRight, Check, Copy, RotateCcw, Settings2 } from 'lucide-react';
import { Brand } from '@/components/Wordmark';

const OrbitTitle = lazy(() => import('@/components/OrbitTitle'));
const passes = [
  {
    key: 'client',
    title: 'Festivalier',
    description: 'Program, hartă și rezervări',
    path: '/app?fresh=1',
  },
  { key: 'staff', title: 'Echipă', description: 'Locații, cozi și validare', path: '/staff' },
];

function originFor(value: string) {
  try {
    const url = new URL(value);
    if (
      ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      url.origin.length <= 256
    )
      return url;
  } catch {
    return null;
  }
  return null;
}

export function EntryQrPage() {
  const lan = typeof __LAN_ORIGIN__ === 'string' ? originFor(__LAN_ORIGIN__) : null;
  if (lan && window.location.port) lan.port = window.location.port;
  const [base, setBase] = useState(window.location.origin);
  const [edit, setEdit] = useState(false);
  const [replay, setReplay] = useState(0);
  const [copied, setCopied] = useState('');
  const url = originFor(base);
  const local = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      setCopied('error');
    }
    window.setTimeout(() => setCopied((old) => (old === value || old === 'error' ? '' : old)), 2000);
  }
  return (
    <div className="sr qr-page">
      <header className="sr-header">
        <a href="/">
          <Brand />
        </a>
        <div className="tool-links">
          <button
            id="qr-replay-intro-btn"
            title="Reia animația"
            aria-label="Reia animația"
            onClick={() => setReplay((n) => n + 1)}
          >
            <RotateCcw size={19} />
          </button>
          <button aria-expanded={edit} onClick={() => setEdit(!edit)}>
            <Settings2 size={19} />
            Adresă
          </button>
        </div>
      </header>
      {edit && (
        <div className="qr-editor">
          <label htmlFor="qr-base-url-input">Adresa serverului</label>
          <input
            id="qr-base-url-input"
            type="url"
            aria-invalid={!url}
            value={base}
            onChange={(e) => setBase(e.target.value)}
          />
          {local && lan && lan.origin !== window.location.origin && (
            <button onClick={() => setBase(lan.origin)}>Adresă LAN</button>
          )}
          <button id="qr-reset-url-btn" onClick={() => setBase(window.location.origin)}>
            Resetează
          </button>
        </div>
      )}
      <main>
        <div className="qr-chrome">
          <Suspense fallback={null}>
            <OrbitTitle type={false} />
          </Suspense>
        </div>
        <div className="qr-display" key={replay}>
          <div className="qr-lead">
            <div className="sr-location">NIBIRU &nbsp; / &nbsp; COSTINEȘTI</div>
            <h1>
              Acces <br />
              rapid<span>.</span>
            </h1>
            <p>
              {local
                ? 'Deschide un link pe acest dispozitiv. Pentru scanare de pe telefon, setează o adresă accesibilă în rețea.'
                : 'Scanează codul cu telefonul sau deschide linkul potrivit.'}
            </p>
          </div>
          {url ? (
            passes.map(({ title, key, description, path }, i) => {
              const link = url.origin + path;
              return (
                <article key={key} className="qr-pass">
                  <div className="qr-stub">
                    <span>0{i + 1} / 02</span>
                    <i />
                  </div>
                  <h2>{title}</h2>
                  <p>{description}</p>
                  <QRCodeSVG
                    value={link}
                    title={'Acces ' + title}
                    size={320}
                    level="M"
                    marginSize={4}
                    bgColor="#ffffff"
                    fgColor="#09090b"
                  />
                  <div className="qr-seam" />
                  <div className="qr-links">
                    <a href={link}>
                      Deschide <ArrowUpRight size={20} />
                    </a>
                    <button
                      type="button"
                      aria-label={'Copiază linkul pentru ' + title}
                      onClick={() => copy(link)}
                    >
                      {copied === link ? <Check size={19} /> : <Copy size={19} />}
                    </button>
                  </div>
                  <code id={'qr-' + key + '-url'}>{link}</code>
                </article>
              );
            })
          ) : (
            <p role="alert">Introdu o adresă completă, de exemplu https://festival.ro</p>
          )}
        </div>
        <span role="status" className="qr-message">
          {copied === 'error'
            ? 'Selectează linkul pentru a-l copia manual.'
            : copied
              ? 'Link copiat'
              : ''}
        </span>
      </main>
    </div>
  );
}
