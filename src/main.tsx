import { isKaifeng } from './lib/view-navigation';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = createRoot(document.getElementById('root')!);
if (isKaifeng(location.search)) {
  document.title = 'Beneath Kaifeng · China and the rivers that shaped power';
  document.body.style.background = '#101917';
  if (!new URLSearchParams(location.search).has('chapter')) {
    const preload = document.createElement('link');
    preload.rel = 'preload';
    preload.as = 'image';
    preload.fetchPriority = 'high';
    preload.href = import.meta.env.BASE_URL + 'beneath-kaifeng/stills/street.webp';
    document.head.appendChild(preload);
  }
  void import('./specials/beneath-kaifeng/Player').then(({ Player }) => {
    root.render(
      <StrictMode>
        <Player />
      </StrictMode>,
    );
  });
} else {
  void import('./App').then(({ App }) => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
}
